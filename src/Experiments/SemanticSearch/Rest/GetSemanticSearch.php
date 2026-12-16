<?php

namespace MediaWiki\Extension\ReaderExperiments\Experiments\SemanticSearch\Rest;

use MediaWiki\Api\ApiBase;
use MediaWiki\Config\Config;
use MediaWiki\Extension\ReaderExperiments\Experiments\SemanticSearch\Utils\Api\ActionApi;
use MediaWiki\Extension\ReaderExperiments\Experiments\SemanticSearch\Utils\Api\Exception;
use MediaWiki\Extension\ReaderExperiments\Experiments\SemanticSearch\Utils\Api\RestApi;
use MediaWiki\Extension\ReaderExperiments\Experiments\SemanticSearch\Utils\SemanticSearchRequestInspector;
use MediaWiki\Extension\ReaderExperiments\Experiments\SemanticSearch\Utils\Snippet;
use MediaWiki\Extension\ReaderExperiments\Experiments\SemanticSearch\Utils\TextFragment;
use MediaWiki\Language\Language;
use MediaWiki\MainConfigNames;
use MediaWiki\Parser\Sanitizer;
use MediaWiki\Request\FauxRequest;
use MediaWiki\Rest\Handler;
use MediaWiki\Rest\HttpException;
use MediaWiki\Rest\Response;
use MediaWiki\Title\Title;
use Wikimedia\ParamValidator\ParamValidator;
use Wikimedia\ParamValidator\TypeDef\IntegerDef;

/**
 * Rest endpoint to provide the necessary data relevant to Special:SemanticSearch.
 * It wraps action API search with optional data requested through `data`. Given that
 * we'll be doing that both on frontend (snappy interactive experience) and backend
 * (no-JS fallback), this is being bundled in a single place to avoid duplication.
 *
 * GET /semanticsearch/v0/{term}
 */
class GetSemanticSearch extends Handler {
	// Public to enable testing
	public const TYPE_SEMANTIC = 'semantic';
	private const TYPE_LEXICAL = 'lexical';

	// Protected to enable testing
	protected ActionApi $actionApiRequest;
	protected RestApi $restApiRequest;
	protected Config $config;
	protected Language $contentLanguage;
	protected SemanticSearchRequestInspector $inspector;

	public function __construct(
		ActionApi $actionApiRequest,
		RestApi $restApiRequest,
		Config $config,
		Language $contentLanguage,
		SemanticSearchRequestInspector $inspector,
	) {
		$this->actionApiRequest = $actionApiRequest;
		$this->restApiRequest = $restApiRequest;
		$this->config = $config;
		$this->contentLanguage = $contentLanguage;
		$this->inspector = $inspector;
	}

	public function execute(): Response {
		if ( !$this->config->get( 'ReaderExperimentsSemanticSearchEnabled' ) ) {
			throw new HttpException( 'Semantic search is disabled', 404 );
		}

		$params = $this->getValidatedParams();

		if ( !$this->isSupportedType( $params['type'], $params['term'], $params['namespace'] ) ) {
			throw new HttpException(
				"Search of type {$params['type']} is not supported for this query",
				400,
			);
		}

		$requestParams = [
			'format' => 'json',
			'uselang' => $params['uselang'],
			'action' => 'query',
			'generator' => 'search',
			'gsrwhat' => 'text',
			'gsrsearch' => $params['term'],
			'gsrnamespace' => implode( '|', $params['namespace'] ),
			'gsrlimit' => $params['limit'],
			'gsroffset' => $params['continue'] ?: 0,
			'gsrsort' => $params['sort'],
			'gsrinfo' => implode( '|', array_intersect( [ 'totalhits', 'suggestion' ], $params['data'] ) ),
			'gsrprop' => 'snippet|redirecttitle|sectiontitle',
			// URLs are needed for result links; other page metadata is opt-in.
			'prop' => 'info',
			'inprop' => 'url',
		];
		if ( in_array( 'thumbnail', $params['data'], true ) ) {
			$requestParams['prop'] .= '|pageimages';
			$requestParams['piprop'] = 'thumbnail';
			$requestParams['pithumbsize'] = 48;
			$requestParams['pilimit'] = $params['limit'];
			$requestParams['pilicense'] = 'any';
			$requestParams['pilangcode'] = $params['uselang'];
		}
		if ( $params['type'] === self::TYPE_SEMANTIC ) {
			$requestParams['cirrusSemanticSearch'] = 'hl';
			$requestParams['cirrusQueryDispatchProfile'] = 'semantic_only';
		}
		$request = new FauxRequest();
		$request->setParams( $requestParams );
		// Grab external results if configured as such; otherwise from local wiki
		$request->setRequestURL( '?' . http_build_query( $request->getQueryValues() ) );

		try {
			$response = $this->actionApiRequest->execute( $request );
		} catch ( Exception $e ) {
			throw new HttpException(
				// We are executing the API in internal mode which means there's no error
				// handling for us, ergo, the API would directly throw ApiUsageException
				// when any non-good status object is returned from the search request.
				// Here, we catch that exception and turn it into a user error as it would
				// have been done by ApiMain if the search API request were to come
				// from a remote client.
				// See T379293 and its numerous subtasks and their duplicates.
				$e->getMessage(),
				400,
			);
		}

		// The search backend sets a search ID header on the response of the
		// FauxRequest. Keep it, so that the caller can correlate its events
		// with this search request.
		$searchId = $request->response()->getHeader( 'X-Search-ID' );

		if ( isset( $response['error'] ) ) {
			throw new HttpException(
				$response['error']['info'] ?? '',
				400,
				array_diff_key( $response['error'], [ 'info' => '' ] )
			);
		}

		$results = array_values( $response['query']['pages'] ?? [] );
		uasort( $results, static function ( $a, $b ) {
			return $a['index'] <=> $b['index'];
		} );

		// Enrich each search result with attribution data if requested
		$attributionApiData = [ 'referencecount', 'contributorcount' ];
		$needsAttributionApi = (bool)array_intersect( $attributionApiData, $params[ 'data' ] );
		if ( $needsAttributionApi ) {
			foreach ( $results as &$result ) {
				$attribution = $this->fetchAttribution( $result['title'] ?? null );
				$referenceCount = $attribution['trust_and_relevance']['reference_count'] ?? null;
				// Contributor count of total_unique does not exclude known_bots.
				// This matches the mobile app experience and is intentional unless directed otherwise (T438419)
				$contributorCount = $attribution['trust_and_relevance']['contributor_counts']['total_unique'] ?? null;

				// Use 'referencecount'/'contributorcount' for consistency with other keys
				if (
					$referenceCount !== null &&
					in_array( 'referencecount', $params[ 'data' ], true )
				) {
					$result['referencecount'] = $referenceCount;
				}

				if (
					$contributorCount !== null &&
					in_array( 'contributorcount', $params[ 'data' ], true )
				) {
					$result['contributorcount'] = $contributorCount;
				}
			}
			unset( $result );
		}

		$results = array_map(
			function ( array $result ) use ( $params ) {
				if ( in_array( 'targeturl', $params[ 'data' ] ) ) {
					$result['targeturl'] = $this->getTargetUrl( $result );
				}
				if ( in_array( 'truncatedsnippet', $params[ 'data' ] ) ) {
					$result['truncatedsnippet'] = ( new Snippet( $result['snippet'] ?? '' ) )->truncate();
				}
				return $result;
			},
			$results
		);

		$restResponse = $this->getResponseFactory()->createJson( [
			'results' => $results,
			'info' => $response['query']['searchinfo'] ?? [],
			'continue' => $response['continue']['gsroffset'] ?? null,
			'warnings' => $response['warnings']['search']['warnings'] ?? null,
		] );
		if ( $searchId !== null ) {
			$restResponse->setHeader( 'X-Search-ID', $searchId );
		}
		return $restResponse;
	}

	/**
	 * Fetches the reference count of a page from the
	 * WikimediaCustomizations signals REST endpoint:
	 * /attribution/v0-beta/pages/{title}/signals?expand=trust_and_relevance
	 *
	 * Should be called alongside a search request. Any failure
	 * (null title, API URL not built, failed request, response with an error message)
	 * degrades to a null return value so that the search response is not affected.
	 *
	 * @param string|null $titleText
	 * @return array|null
	 */
	protected function fetchAttribution( ?string $titleText ): ?array {
		if ( $titleText === null ) {
			return null;
		}

		$url = $this->buildSignalsApiUrl( $titleText );
		if ( $url === null ) {
			return null;
		}

		$request = new FauxRequest();
		$request->setParams( [ 'expand' => [ 'trust_and_relevance' ] ] );
		$request->setRequestURL( $url );

		try {
			$response = $this->restApiRequest->execute( $request );
		} catch ( Exception ) {
			return null;
		}

		// Successful request, but error message in the response
		if ( isset( $response['errorKey'] ) ) {
			return null;
		}

		return $response;
	}

	/**
	 * Builds the WikimediaCustomizations signals REST URL for the given page title.
	 *
	 * @param string $titleText
	 * @return string|null
	 */
	protected function buildSignalsApiUrl( string $titleText ): ?string {
		$title = Title::newFromText( $titleText );

		// Invalid title
		if ( $title === null || $title->getDBkey() === '' ) {
			return null;
		}
		// Interwiki title
		if ( $title->getInterwiki() !== '' ) {
			return null;
		}

		$base = $this->config->get( MainConfigNames::RestPath );
		return $base . '/attribution/v0-beta/pages/' . rawurlencode( $title->getDBkey() ) . '/signals';
	}

	/**
	 * Url to send the reader to when they click through on a result.
	 *
	 * For semantic results this carries a text fragment directive pointing at the
	 * passage that was matched, so the browser scrolls to and highlights it.
	 *
	 * Lexical results keep the plain article url. Their snippet highlights are
	 * single words rather than one contiguous passage, so a directive built
	 * from the longest searchmatch span could land on the wrong occurrence of
	 * a common word instead of the one actually matched.
	 *
	 * Protected to enable testing.
	 */
	protected function getTargetUrl( array $result ): string {
		$canonicalUrl = $result['canonicalurl'] ?? '';

		// Escape the anchor here rather than in TextFragment, since Sanitizer
		// reads $wgFragmentMode from globals and that would put the fragment
		// building beyond the reach of unit tests.
		$sectionTitle = $result['sectiontitle'] ?? null;
		$sectionAnchor = $sectionTitle !== null
			? Sanitizer::escapeIdForLink( TextFragment::normalizeText( $sectionTitle ) )
			: null;

		return TextFragment::buildUrl( $canonicalUrl, $result['snippet'] ?? null, $sectionAnchor );
	}

	/**
	 * Returns a boolean to indicate whether the given search type
	 * is one that can be handled.
	 *
	 * Semantic search does not support:
	 * - non-main namespace search
	 * - non-main namespace prefixes
	 * - keywords like insource:, incategory:, hastemplate:, filesize:, etc.
	 * - Lucene/CirrusSearch operators
	 */
	private function isSupportedType( string $type, string $term, array $namespaces ): bool {
		// Non-main namespace search
		if ( $type === self::TYPE_SEMANTIC ) {
			if ( count( $namespaces ) !== 1 || !in_array( NS_MAIN, $namespaces ) ) {
				return false;
			}

			// Non-main namespace prefixes
			if ( $this->inspector->hasNonMainNamespace( $term ) ) {
				return false;
			}

			// Keywords and Lucene/CirrusSearch operators
			if ( $this->inspector->hasAdvancedSyntax( $term ) ) {
				return false;
			}
		}

		return true;
	}

	public function needsWriteAccess(): bool {
		return false;
	}

	public function getParamSettings(): array {
		return [
			'term' => [
				self::PARAM_SOURCE => 'path',
				ParamValidator::PARAM_TYPE => 'string',
				ParamValidator::PARAM_REQUIRED => true,
			],
			'type' => [
				self::PARAM_SOURCE => 'query',
				ParamValidator::PARAM_TYPE => 'string',
				ParamValidator::PARAM_DEFAULT => self::TYPE_LEXICAL,
			],
			'namespace' => [
				self::PARAM_SOURCE => 'query',
				ParamValidator::PARAM_TYPE => 'integer',
				ParamValidator::PARAM_ISMULTI => true,
				ParamValidator::PARAM_DEFAULT => NS_MAIN,
			],
			'limit' => [
				self::PARAM_SOURCE => 'query',
				ParamValidator::PARAM_TYPE => 'integer',
				ParamValidator::PARAM_DEFAULT => 40,
				IntegerDef::PARAM_MIN => 1,
				IntegerDef::PARAM_MAX => ApiBase::LIMIT_BIG1,
				IntegerDef::PARAM_MAX2 => ApiBase::LIMIT_BIG2
			],
			'continue' => [
				self::PARAM_SOURCE => 'query',
				ParamValidator::PARAM_TYPE => 'integer',
				ParamValidator::PARAM_DEFAULT => 0,
			],
			'sort' => [
				self::PARAM_SOURCE => 'query',
				ParamValidator::PARAM_TYPE => 'string',
				ParamValidator::PARAM_DEFAULT => 'relevance',
			],
			'data' => [
				self::PARAM_SOURCE => 'query',
				ParamValidator::PARAM_TYPE => [
					'thumbnail',
					'suggestion',
					'totalhits',
					'referencecount',
					'contributorcount',
					'targeturl',
					'truncatedsnippet',
				],
				ParamValidator::PARAM_ISMULTI => true,
				ParamValidator::PARAM_DEFAULT => [],
			],
			'uselang' => [
				self::PARAM_SOURCE => 'query',
				ParamValidator::PARAM_TYPE => 'string',
				ParamValidator::PARAM_DEFAULT => $this->contentLanguage->getCode(),
			],
		];
	}
}

<?php

/**
 * Checks whether an article has up-to-date audio.
 *
 * The audio and its article list (index.json) are hosted at:
 * https://analytics.wikimedia.org/published/datasets/ml/tts/experiment-v2/
 *
 * We cache the list on the server for one hour so we don't download it on every
 * page view. If the download fails or the data is invalid, we wait five minutes
 * before trying again. Concurrent requests reuse the stale value during refresh,
 * or treat audio as unavailable while the first request fills an empty cache.
 *
 * If the audio matches the article's latest revision, return the path to its
 * playback instructions (manifest). Otherwise, return null so the page can
 * show "Audio not available".
 *
 * @file
 */

namespace MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud;

use MediaWiki\Http\HttpRequestFactory;
use WANObjectCache;

/** Cached metadata shared by all read-aloud page views. */
class AudioIndex {
	public const BASE_URL = 'https://analytics.wikimedia.org/published/datasets/ml/tts/experiment-v2/';

	public function __construct(
		private WANObjectCache $cache,
		private HttpRequestFactory $httpRequestFactory
	) {
	}

	/** Return true when the index has audio for the article, for any revision. */
	public function hasArticle( string $wikiId, int $pageId ): bool {
		$index = $this->getIndex();
		return ( $index['wiki'] ?? null ) === $wikiId && isset( $index['articles'][$pageId] );
	}

	/** Return a manifest only when the corpus matches the article's current revision. */
	public function getManifestPath( string $wikiId, int $pageId, int $revisionId ): ?string {
		$index = $this->getIndex();
		$article = $index['articles'][$pageId] ?? null;
		if ( ( $index['wiki'] ?? null ) !== $wikiId || !$article ||
			$revisionId <= 0 || $article['revision'] !== $revisionId
		) {
			return null;
		}
		return $article['manifest'];
	}

	/**
	 * Return the cached index. The value is an empty array when the index is unavailable.
	 *
	 * @return array{wiki?: string, articles?: array<int, array{revision: int, manifest: string}>}
	 */
	private function getIndex(): array {
		return $this->cache->getWithSetCallback(
			$this->cache->makeGlobalKey( 'ReaderExperiments', 'read-aloud-index', 'v1' ),
			$this->cache::TTL_HOUR,
			function ( $oldValue, &$ttl ) {
				$response = $this->httpRequestFactory->get(
					self::BASE_URL . 'index.json',
					[ 'timeout' => 5 ],
					self::class . '::getIndex'
				);
				$data = $response === null ? null : json_decode( $response, true );
				if ( !is_array( $data ) || ( $data['schema_version'] ?? null ) !== 1 ||
					!is_string( $data['wiki_id'] ?? null ) || !is_array( $data['articles'] ?? null )
				) {
					// Cache failures too, so an outage does not cause a request on every view.
					$ttl = $this->cache::TTL_MINUTE * 5;
					return [];
				}
				$articles = [];
				foreach ( $data['articles'] as $article ) {
					$page = $article['page_id'] ?? null;
					$revision = $article['rev_id'] ?? null;
					$manifest = $article['manifest'] ?? null;
					if ( !is_int( $page ) || $page <= 0 || !is_int( $revision ) || $revision <= 0 ||
						$manifest !== $data['wiki_id'] . "/$page/$revision/manifest.json"
					) {
						continue;
					}
					// Omit section metadata to keep the shared cache value small.
					$articles[$page] = [ 'revision' => $revision, 'manifest' => $manifest ];
				}
				return [ 'wiki' => $data['wiki_id'], 'articles' => $articles ];
			},
			[
				'lockTSE' => 30,
				'busyValue' => [],
			]
		);
	}
}

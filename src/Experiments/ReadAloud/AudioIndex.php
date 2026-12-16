<?php

/**
 * Checks whether an article is in the audio corpus.
 *
 * The audio and its article list (index.json) are hosted at:
 * https://analytics.wikimedia.org/published/datasets/ml/tts/experiment-v2/
 *
 * The corpus is a fixed set of articles, so the page IDs are shipped in
 * audioIndex.json. Checking it does not make HTTP requests during page
 * views (T447688).
 *
 * Whether the audio matches the article's current revision (freshness) is
 * checked in the browser, when the reader clicks the speaker button.
 *
 * @file
 */

namespace MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud;

/** Page IDs of the articles in the audio corpus. */
class AudioIndex {
	public const BASE_URL = 'https://analytics.wikimedia.org/published/datasets/ml/tts/experiment-v2/';
	public const INDEX_FILE = __DIR__ . '/audioIndex.json';

	/** @var array<int, true>|null Page IDs as keys, loaded on first use. */
	private ?array $pageIds = null;
	private ?string $wikiId = null;

	public function __construct(
		private string $indexFile = self::INDEX_FILE
	) {
	}

	/** Return true when the corpus has audio for the article, for any revision. */
	public function hasArticle( string $wikiId, int $pageId ): bool {
		$this->load();
		return $this->wikiId === $wikiId && isset( $this->pageIds[$pageId] );
	}

	/**
	 * Return where the revision's manifest would be, when the article is in the
	 * corpus. The manifest exists only if the audio was generated for this
	 * revision, which the browser checks by requesting it.
	 */
	public function getManifestPath( string $wikiId, int $pageId, int $revisionId ): ?string {
		if ( $revisionId <= 0 || !$this->hasArticle( $wikiId, $pageId ) ) {
			return null;
		}
		return "$wikiId/$pageId/$revisionId/manifest.json";
	}

	private function load(): void {
		if ( $this->pageIds !== null ) {
			return;
		}
		$this->pageIds = [];
		$json = file_get_contents( $this->indexFile );
		$data = $json === false ? null : json_decode( $json, true );
		if ( !is_array( $data ) || !is_string( $data['wiki_id'] ?? null ) ||
			!is_array( $data['page_ids'] ?? null )
		) {
			return;
		}
		$this->wikiId = $data['wiki_id'];
		foreach ( $data['page_ids'] as $pageId ) {
			if ( is_int( $pageId ) && $pageId > 0 ) {
				$this->pageIds[$pageId] = true;
			}
		}
	}
}

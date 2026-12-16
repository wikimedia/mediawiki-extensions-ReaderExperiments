<?php

namespace MediaWiki\Extension\ReaderExperiments\Tests\Experiments\ReadAloud;

use MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\AudioIndex;
use MediaWikiUnitTestCase;

/**
 * @group ReaderExperiments
 * @covers \MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\AudioIndex
 */
class AudioIndexTest extends MediaWikiUnitTestCase {
	private const FIXTURE = __DIR__ . '/fixtures/audioIndex.json';

	public static function provideHasArticle(): array {
		return [
			'in corpus' => [ 'testwiki', 42, true ],
			'other page' => [ 'testwiki', 1, false ],
			'other wiki' => [ 'otherwiki', 42, false ],
			'string ID is ignored' => [ 'testwiki', 44, false ],
		];
	}

	/**
	 * @dataProvider provideHasArticle
	 */
	public function testHasArticle( string $wikiId, int $pageId, bool $expected ): void {
		$this->assertSame( $expected, ( new AudioIndex( self::FIXTURE ) )->hasArticle( $wikiId, $pageId ) );
	}

	public static function provideGetManifestPath(): array {
		return [
			'in corpus' => [ 'testwiki', 42, 1000, 'testwiki/42/1000/manifest.json' ],
			'not in corpus' => [ 'testwiki', 1, 1000, null ],
			'unknown revision' => [ 'testwiki', 42, 0, null ],
		];
	}

	/**
	 * @dataProvider provideGetManifestPath
	 */
	public function testGetManifestPath(
		string $wikiId,
		int $pageId,
		int $revisionId,
		?string $expected
	): void {
		$this->assertSame(
			$expected,
			( new AudioIndex( self::FIXTURE ) )->getManifestPath( $wikiId, $pageId, $revisionId )
		);
	}

	public function testInvalidFileMeansNoArticles(): void {
		$audioIndex = new AudioIndex( __FILE__ );
		$this->assertFalse( $audioIndex->hasArticle( 'testwiki', 42 ) );
	}

	public function testShippedIndexIsValid(): void {
		$data = json_decode( file_get_contents( AudioIndex::INDEX_FILE ), true );
		$this->assertIsString( $data['wiki_id'] );
		$this->assertNotEmpty( $data['page_ids'] );
		$this->assertContainsOnly( 'int', $data['page_ids'] );
		$this->assertTrue( ( new AudioIndex() )->hasArticle( $data['wiki_id'], $data['page_ids'][0] ) );
	}
}

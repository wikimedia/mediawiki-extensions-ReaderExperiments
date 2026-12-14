<?php

namespace MediaWiki\Extension\ReaderExperiments\Tests\Experiments\ReadAloud;

use MediaWiki\Config\HashConfig;
use MediaWiki\Context\IContextSource;
use MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\AudioIndex;
use MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\Hooks;
use MediaWiki\Output\OutputPage;
use MediaWiki\Request\FauxRequest;
use MediaWiki\Skin\Skin;
use MediaWiki\Title\Title;
use MediaWiki\User\User;
use MediaWikiUnitTestCase;

/**
 * @group ReaderExperiments
 * @covers \MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\Hooks
 */
class HooksTest extends MediaWikiUnitTestCase {
	private const STYLES_MODULE = 'ext.readerExperiments/readAloud.styles';
	private const INSTRUMENTATION_MODULE = 'ext.readerExperiments/readAloud.instrumentation';
	private const PAGE_ID = 42;
	private const REVISION_ID = 1000;
	private const MANIFEST_PATH = 'testwiki/42/1000/manifest.json';

	private function newOutput(
		?string $group,
		string $skinName = 'minerva',
		bool $isRegistered = false
	): OutputPage {
		$user = $this->createMock( User::class );
		$user->method( 'isRegistered' )->willReturn( $isRegistered );
		$user->method( 'isTemp' )->willReturn( false );

		$title = $this->createMock( Title::class );
		$title->method( 'getNamespace' )->willReturn( NS_MAIN );
		$title->method( 'getArticleID' )->willReturn( self::PAGE_ID );

		$context = $this->createMock( IContextSource::class );
		$context->method( 'getRequest' )->willReturn( new FauxRequest(
			$group === null ? [] : [ 'mpo' => Hooks::EXPERIMENT_NAME . ':' . $group ]
		) );
		$context->method( 'getTitle' )->willReturn( $title );

		$skin = $this->createMock( Skin::class );
		$skin->method( 'getSkinName' )->willReturn( $skinName );

		$out = $this->createMock( OutputPage::class );
		$out->method( 'getUser' )->willReturn( $user );
		$out->method( 'getContext' )->willReturn( $context );
		$out->method( 'getSkin' )->willReturn( $skin );
		$out->method( 'isArticle' )->willReturn( true );
		$out->method( 'isRevisionCurrent' )->willReturn( true );
		$out->method( 'getRevisionId' )->willReturn( self::REVISION_ID );

		return $out;
	}

	private function newHooks( bool $isInAudioIndex = true ): Hooks {
		$audioIndex = $this->createMock( AudioIndex::class );
		$audioIndex->method( 'hasArticle' )->willReturn( $isInAudioIndex );
		$audioIndex->method( 'getManifestPath' )->willReturn( self::MANIFEST_PATH );

		return new Hooks(
			$audioIndex,
			new HashConfig( [ 'ReaderExperimentsReadAloudAudioArticlesUrl' => '' ] )
		);
	}

	public static function provideEnrolledGroups(): array {
		return [
			'control' => [ Hooks::GROUP_CONTROL ],
			'treatment' => [ Hooks::GROUP_TREATMENT ],
		];
	}

	/**
	 * @dataProvider provideEnrolledGroups
	 */
	public function testStylesModuleAddedForEnrolledGroups( string $group ): void {
		// Outside the audio index, so that the styles do not depend on the corpus.
		$out = $this->newOutput( $group );
		$out->expects( $this->once() )
			->method( 'addModuleStyles' )
			->with( self::STYLES_MODULE );

		$this->newHooks( false )->onBeforePageDisplay( $out, $out->getSkin() );
	}

	public static function provideNotEligible(): array {
		return [
			'not enrolled' => [ null, 'minerva', false ],
			'unknown group' => [ 'unknown', 'minerva', false ],
			'outside Minerva' => [ Hooks::GROUP_TREATMENT, 'vector-2022', false ],
			'registered user' => [ Hooks::GROUP_TREATMENT, 'minerva', true ],
		];
	}

	/**
	 * @dataProvider provideNotEligible
	 */
	public function testNothingAddedWhenNotEligible(
		?string $group,
		string $skinName,
		bool $isRegistered
	): void {
		$out = $this->newOutput( $group, $skinName, $isRegistered );
		$out->expects( $this->never() )->method( 'addModuleStyles' );
		$out->expects( $this->never() )->method( 'addModules' );
		$out->expects( $this->never() )->method( 'addJsConfigVars' );

		$this->newHooks()->onBeforePageDisplay( $out, $out->getSkin() );
	}

	public static function provideGroupsAndIndex(): array {
		$instrumentation = [ self::INSTRUMENTATION_MODULE ];
		return [
			'control, in index' => [ Hooks::GROUP_CONTROL, true, $instrumentation, null ],
			'control, not in index' => [ Hooks::GROUP_CONTROL, false, [], null ],
			'treatment, in index' => [ Hooks::GROUP_TREATMENT, true, $instrumentation, self::MANIFEST_PATH ],
			'treatment, not in index' => [ Hooks::GROUP_TREATMENT, false, $instrumentation, null ],
		];
	}

	/**
	 * @dataProvider provideGroupsAndIndex
	 */
	public function testModulesAndConfig(
		string $group,
		bool $isInAudioIndex,
		array $expectedModules,
		?string $expectedManifestPath
	): void {
		$out = $this->newOutput( $group );
		$addedModules = [];
		$out->method( 'addModules' )->willReturnCallback(
			static function ( $module ) use ( &$addedModules ) {
				$addedModules[] = $module;
			}
		);
		$jsConfigVars = [];
		$out->method( 'addJsConfigVars' )->willReturnCallback(
			static function ( $key, $value ) use ( &$jsConfigVars ) {
				$jsConfigVars[$key] = $value;
			}
		);

		$this->newHooks( $isInAudioIndex )->onBeforePageDisplay( $out, $out->getSkin() );

		$this->assertSame( $expectedModules, $addedModules );
		if ( $expectedModules ) {
			$this->assertSame( $isInAudioIndex, $jsConfigVars['wgReaderExperimentsReadAloudIsInAudioIndex'] );
		} else {
			$this->assertSame( [], $jsConfigVars );
		}
		if ( $group === Hooks::GROUP_TREATMENT ) {
			$this->assertSame(
				$expectedManifestPath,
				$jsConfigVars['wgReaderExperimentsReadAloud']['manifestPath']
			);
		} else {
			$this->assertArrayNotHasKey( 'wgReaderExperimentsReadAloud', $jsConfigVars );
		}
	}
}

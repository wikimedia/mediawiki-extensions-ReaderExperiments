<?php

namespace MediaWiki\Extension\ReaderExperiments\Tests\Experiments\ReadAloud;

use MediaWiki\Config\Config;
use MediaWiki\Context\IContextSource;
use MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\AudioIndex;
use MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\Hooks;
use MediaWiki\Output\OutputPage;
use MediaWiki\Request\FauxRequest;
use MediaWiki\Skin\Skin;
use MediaWiki\Title\Title;
use MediaWikiUnitTestCase;

/**
 * @group ReaderExperiments
 * @covers \MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\Hooks
 */
class HooksTest extends MediaWikiUnitTestCase {
	private const STYLES_MODULE = 'ext.readerExperiments/readAloud.styles';

	private function newOutput(
		FauxRequest $request,
		int $namespace = NS_MAIN,
		string $skinName = 'minerva'
	): OutputPage {
		$title = $this->createMock( Title::class );
		$title->method( 'getNamespace' )->willReturn( $namespace );

		$context = $this->createMock( IContextSource::class );
		$context->method( 'getRequest' )->willReturn( $request );
		$context->method( 'getTitle' )->willReturn( $title );

		$skin = $this->createMock( Skin::class );
		$skin->method( 'getSkinName' )->willReturn( $skinName );

		$out = $this->createMock( OutputPage::class );
		$out->method( 'getContext' )->willReturn( $context );
		$out->method( 'getSkin' )->willReturn( $skin );
		$out->method( 'isArticle' )->willReturn( true );
		$out->method( 'isRevisionCurrent' )->willReturn( true );
		// No revision, so the audio lookup (and wiki id resolution) is skipped
		$out->method( 'getRevisionId' )->willReturn( null );

		return $out;
	}

	private function newHooks(): Hooks {
		return new Hooks(
			$this->createMock( AudioIndex::class ),
			$this->createMock( Config::class )
		);
	}

	public static function provideEnrolledGroups(): array {
		return [
			'control' => [ 'control' ],
			'treatment' => [ 'treatment' ],
		];
	}

	/**
	 * @dataProvider provideEnrolledGroups
	 */
	public function testStylesModuleAddedForEnrolledGroups( string $group ): void {
		$out = $this->newOutput( new FauxRequest( [ 'mpo' => Hooks::EXPERIMENT_NAME . ':' . $group ] ) );
		$out->expects( $this->once() )
			->method( 'addModuleStyles' )
			->with( self::STYLES_MODULE );

		$this->newHooks()->onBeforePageDisplay( $out, $out->getSkin() );
	}

	public function testStylesModuleNotAddedWhenNotEnrolled(): void {
		$out = $this->newOutput( new FauxRequest() );
		$out->expects( $this->never() )->method( 'addModuleStyles' );

		$this->newHooks()->onBeforePageDisplay( $out, $out->getSkin() );
	}

	public function testStylesModuleNotAddedOutsideMinerva(): void {
		$out = $this->newOutput(
			new FauxRequest( [ 'mpo' => Hooks::EXPERIMENT_NAME . ':control' ] ),
			NS_MAIN,
			'vector-2022'
		);
		$out->expects( $this->never() )->method( 'addModuleStyles' );

		$this->newHooks()->onBeforePageDisplay( $out, $out->getSkin() );
	}

	public function testMainModuleOnlyAddedForTreatment(): void {
		$out = $this->newOutput( new FauxRequest( [ 'mpo' => Hooks::EXPERIMENT_NAME . ':control' ] ) );
		$out->expects( $this->never() )->method( 'addModules' );
		$this->newHooks()->onBeforePageDisplay( $out, $out->getSkin() );

		$out = $this->newOutput( new FauxRequest( [ 'mpo' => Hooks::EXPERIMENT_NAME . ':treatment' ] ) );
		$out->expects( $this->once() )
			->method( 'addModules' )
			->with( 'ext.readerExperiments/readAloud' );
		$this->newHooks()->onBeforePageDisplay( $out, $out->getSkin() );
	}
}

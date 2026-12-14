<?php
/**
 * This program is free software; you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation; either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with this program; if not, write to the Free Software Foundation, Inc.,
 * 51 Franklin Street, Fifth Floor, Boston, MA 02110-1301 USA.
 *
 * @file
 */

namespace MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud;

use MediaWiki\Config\Config;
use MediaWiki\Extension\ReaderExperiments\Common\FeatureFlagExperiment;
use MediaWiki\Extension\TestKitchen\Sdk\ExperimentManager;
use MediaWiki\Output\Hook\BeforePageDisplayHook;
use MediaWiki\WikiMap\WikiMap;

class Hooks implements BeforePageDisplayHook {
	// TODO: update to official experiment name
	public const EXPERIMENT_NAME = 'read-aloud';
	public const GROUP_TREATMENT = 'treatment';
	public const GROUP_CONTROL = 'control';

	public function __construct(
		private AudioIndex $audioIndex,
		private Config $config,
		private ?ExperimentManager $experimentManager = null
	) {
	}

	/**
	 * Experiment gating logic. The following criteria must be met:
	 * - user is logged out
	 * - page is an article
	 * - page is the current revision
	 * - skin is Minerva
	 * - user is enrolled into the experiment
	 * - article is in the audio index (AKA corpus).
	 *   For the treatment group, the module loads on all articles,
	 *   and the browser loads the player only after exposure (T447768)
	 *
	 * @inheritDoc
	 */
	public function onBeforePageDisplay( $out, $skin ): void {
		$user = $out->getUser();

		// User is not logged out.
		if ( $user->isRegistered() && !$user->isTemp() ) {
			return;
		}

		$context = $out->getContext();
		$title = $context->getTitle();

		// Page is not:
		// - an article
		// - the current revision
		// Skin is not Minerva.
		if (
			!$title ||
			!$out->isArticle() ||
			!$out->isRevisionCurrent() ||
			$title->getNamespace() !== NS_MAIN ||
			$out->getSkin()->getSkinName() !== 'minerva'
		) {
			return;
		}

		$experiment = new FeatureFlagExperiment(
			$this->experimentManager,
			$context->getRequest(),
			self::EXPERIMENT_NAME
		);

		// User is not enrolled.
		if ( !$experiment->isAssignedGroup( self::GROUP_TREATMENT, self::GROUP_CONTROL ) ) {
			return;
		}

		// Hide the Minerva download button in both control and treatment. This
		// prevents the toolbar from flashing the download button before it is hidden.
		$out->addModuleStyles( 'ext.readerExperiments/readAloud.styles' );

		$wikiId = WikiMap::getCurrentWikiId();
		$pageId = $title->getArticleID();
		$isInAudioIndex = $this->audioIndex->hasArticle( $wikiId, $pageId );
		$isTreatment = $experiment->isAssignedGroup( self::GROUP_TREATMENT );
		// Both groups get exposure on articles in the audio index.
		// (T447768) Treatment needs the module on all articles:
		// the browser remembers the exposure and then loads the player on later articles.
		if ( !$isInAudioIndex && !$isTreatment ) {
			return;
		}
		$out->addJsConfigVars( 'wgReaderExperimentsReadAloudIsInAudioIndex', $isInAudioIndex );
		$out->addModules( 'ext.readerExperiments/readAloud.instrumentation' );

		if ( !$isTreatment ) {
			return;
		}

		$revisionId = $out->getRevisionId();
		// Audio is unavailable when the article is not in the index, or when the displayed
		// revision is unknown, because we cannot verify that it matches the text being read.
		$manifestPath = $isInAudioIndex && $revisionId !== null && $revisionId > 0
			? $this->audioIndex->getManifestPath( $wikiId, $pageId, $revisionId )
			: null;
		// Tell the browser where to find audio and whether this article has up-to-date audio.
		// Audio availability is cached in the page HTML. New audio becomes available
		// after the index cache refreshes and the CDN serves an updated page.
		$out->addJsConfigVars( 'wgReaderExperimentsReadAloud', [
			'ttsBaseUri' => AudioIndex::BASE_URL,
			'audioArticlesUrl' => $this->config->get( 'ReaderExperimentsReadAloudAudioArticlesUrl' ),
			'manifestPath' => $manifestPath,
		] );
	}
}

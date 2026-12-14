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
	public const GROUP_NAME = 'treatment';

	public function __construct(
		private AudioIndex $audioIndex,
		private Config $config,
		private ?ExperimentManager $experimentManager = null
	) {
	}

	/**
	 * @inheritDoc
	 */
	public function onBeforePageDisplay( $out, $skin ): void {
		$context = $out->getContext();
		$request = $context->getRequest();
		$title = $context->getTitle();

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
			$request,
			self::EXPERIMENT_NAME
		);

		// Hide the Minerva download button in both control and treatment. This
		// prevents the toolbar from flashing the download button before it is hidden.
		if ( $experiment->getAssignedGroup() !== null ) {
			$out->addModuleStyles( 'ext.readerExperiments/readAloud.styles' );
		}

		if ( $experiment->isAssignedGroup( self::GROUP_NAME ) ) {
			$revisionId = $out->getRevisionId();
			// Audio is unavailable when the displayed revision is unknown, because
			// we cannot verify that it matches the text being read.
			$manifestPath = $revisionId !== null && $revisionId > 0
				? $this->audioIndex->getManifestPath(
					WikiMap::getCurrentWikiId(), $title->getArticleID(), $revisionId
				)
				: null;
			// Tell the browser where to find audio and whether this article has up-to-date audio.
			// Audio availability is cached in the page HTML. New audio becomes available
			// after the index cache refreshes and the CDN serves an updated page.
			$out->addJsConfigVars( 'wgReaderExperimentsReadAloud', [
				'ttsBaseUri' => AudioIndex::BASE_URL,
				'audioArticlesUrl' => $this->config->get( 'ReaderExperimentsReadAloudAudioArticlesUrl' ),
				'manifestPath' => $manifestPath,
			] );
			$out->addModules( 'ext.readerExperiments/readAloud' );
		}
	}
}

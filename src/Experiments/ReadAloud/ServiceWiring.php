<?php

// Tell MediaWiki how to create AudioIndex, giving it the cache and HTTP client it needs.

use MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\AudioIndex;
use MediaWiki\MediaWikiServices;

return [
	'ReaderExperiments.ReadAloud.AudioIndex' => static function ( MediaWikiServices $services ): AudioIndex {
		return new AudioIndex( $services->getMainWANObjectCache(), $services->getHttpRequestFactory() );
	},
];

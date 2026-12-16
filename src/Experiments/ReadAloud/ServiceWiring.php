<?php

// Tell MediaWiki how to create AudioIndex.

use MediaWiki\Extension\ReaderExperiments\Experiments\ReadAloud\AudioIndex;

return [
	'ReaderExperiments.ReadAloud.AudioIndex' => static function (): AudioIndex {
		return new AudioIndex();
	},
];

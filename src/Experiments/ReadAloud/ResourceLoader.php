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
use MediaWiki\ResourceLoader\Context;

class ResourceLoader {
	/**
	 * ResourceLoader callback to generate virtual readAloudConfig.json
	 * for the instrumentation.js module.
	 * Provides experiment and group names as a packageFiles virtual module,
	 * so that PHP and JS use the same values.
	 *
	 * @see https://www.mediawiki.org/wiki/ResourceLoader/Package_files#Generated_content
	 *
	 * @param Context $context
	 * @param Config $config
	 * @return array
	 */
	public static function getInstrumentationConfig( Context $context, Config $config ): array {
		return [
			'experimentName' => Hooks::EXPERIMENT_NAME,
			'groupTreatment' => Hooks::GROUP_TREATMENT,
			'groupControl' => Hooks::GROUP_CONTROL,
		];
	}
}

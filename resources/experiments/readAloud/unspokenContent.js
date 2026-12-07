/**
 * Page content that the text-to-speech (TTS) pipeline does not speak.
 *
 * The pipeline removes content at three levels:
 * section headings, HTML tags, and CSS classes.
 * Unspoken section headings are already excluded from the TTS manifest,
 * so there is no need to maintain the same list here:
 * https://github.com/wikimedia/machinelearning-liftwing-inference-services/blob/bc4e6ec51b188b1e0c9c213a09e0d97e9a956ab7/src/models/tts_section_generator/tts_generator/sections.py#L31-L50
 *
 * The other lists must be identical:
 * https://github.com/wikimedia/machinelearning-liftwing-inference-services/blob/bc4e6ec51b188b1e0c9c213a09e0d97e9a956ab7/src/models/tts_section_generator/tts_generator/sections.py#L52-L112
 * If a list is different, some page text does not match the spoken text,
 * and its highlights can be wrong or missing.
 */

/** HTML tags whose content is not spoken. */
const UNSPOKEN_TAGS = [
	'style',
	'script',
	'table',
	'figure',
	'figcaption',
	'math',
	'audio',
	'video'
];

/** CSS classes whose elements are not spoken, without the leading dot. */
const UNSPOKEN_CLASSES = [
	'mw-ref',
	'reference',
	'mw-references-wrap',
	'reflist',
	'citation',
	'refbegin',
	'mw-editsection',
	'infobox',
	'navbox',
	'hatnote',
	'dablink',
	'mwe-math-element',
	'noprint',
	'mw-empty-elt',
	'thumb',
	'gallery',
	'interlinear',
	'IPA',
	'hidden-begin',
	'geo-nondefault',
	'geo-multi-punct',
	'ext-phonos-attribution'
];

/**
 * CSS selector for the elements that are not spoken.
 * The descendants of these elements are not spoken either.
 */
const UNSPOKEN_SELECTOR = [
	...UNSPOKEN_TAGS,
	...UNSPOKEN_CLASSES.map( ( className ) => `.${ className }` )
].join( ',' );

module.exports = {
	UNSPOKEN_TAGS,
	UNSPOKEN_CLASSES,
	UNSPOKEN_SELECTOR
};

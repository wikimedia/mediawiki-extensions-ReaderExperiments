/**
 * Highlight the word that is being spoken.
 *
 * For each section, the highlighter downloads the word and paragraph captions,
 * aligns them to the page, and shows the active cue with the CSS Custom
 * Highlight API. That API does not change the DOM, so other code that uses the
 * article content is not affected.
 * Spec: https://drafts.csswg.org/css-highlight-api-1/
 *
 * If the browser does not support the API, the highlighter does nothing and
 * the audio plays as usual.
 */

const { parseVtt, findCueIndex } = require( './captions.js' );
const { alignSection, createRange } = require( './textAlignment.js' );
const { findSectionBlocks, expandSectionOf } = require( './articleSections.js' );

const WORD_HIGHLIGHT_NAME = 'ext-readerexperiments-readaloud-word';
const PARAGRAPH_HIGHLIGHT_NAME = 'ext-readerexperiments-readaloud-paragraph';

/**
 * @typedef {Object} SectionPosition
 * @property {number} index Index of the section that plays.
 * @property {number} time Time in seconds from the start of the section.
 */

/**
 * @typedef {Object} SectionCaptions
 * @property {import('./captions.js').Cue[]} wordCues
 * @property {import('./textAlignment.js').CueHighlight[]} cueHighlights One for each word cue.
 */

/**
 * Check whether the browser supports the CSS Custom Highlight API.
 *
 * @param {Window} win
 * @return {boolean}
 */
function isHighlightSupported( win ) {
	return Boolean( win.CSS && win.CSS.highlights && typeof win.Highlight === 'function' );
}

/**
 * Get the path of the paragraph captions from the path of the word captions.
 *
 * The manifest does not list the paragraph captions. They are next to the word
 * captions: `lead.vtt` and `lead.paragraphs.vtt`.
 *
 * @param {string} captionsPath For example `enwiki/354917/1368921270/lead.vtt`.
 * @return {string}
 */
function getParagraphCaptionsPath( captionsPath ) {
	return captionsPath.replace( /\.vtt$/, '.paragraphs.vtt' );
}

/**
 * Download and parse a caption file.
 *
 * @param {string} url
 * @return {Promise<import('./captions.js').Cue[]>}
 */
async function fetchCues( url ) {
	const response = await fetch( url );
	if ( !response.ok ) {
		throw new Error( `Unable to load captions: ${ url }` );
	}

	return parseVtt( await response.text() );
}

/**
 * Create a highlighter for one playback of an article.
 *
 * @param {Object} options
 * @param {string} options.ttsBaseUri Base URL of the TTS files.
 * @param {Object[]} options.sections Sections of the TTS manifest.
 * @param {Element|null} options.contentRoot The article content.
 * @param {function(): (SectionPosition|null)} options.getPosition Returns the playback position.
 * @param {function(Range|null): void} [options.onRangeChange] Follow the active text range.
 * @param {Window} [options.win]
 * @return {{update: function(): void, start: function(): void, stop: function(): void,
 *  destroy: function(): void}}
 */
function createWordHighlighter( {
	ttsBaseUri,
	sections,
	contentRoot,
	getPosition,
	onRangeChange = () => {},
	win = window
} ) {
	const isEnabled = isHighlightSupported( win ) && Boolean( contentRoot );
	/** @type {Map<number, Promise<void>>} */
	const loadingSections = new Map();
	/** @type {Map<number, SectionCaptions|null>} Null if the section failed to load. */
	const loadedSections = new Map();
	const expandedSectionIndexes = new Set();
	let shownCueHighlight = null;
	let frameId = null;
	let isDestroyed = false;

	function setHighlight( name, target ) {
		if ( target ) {
			win.CSS.highlights.set( name, new win.Highlight( createRange( target ) ) );
		} else {
			win.CSS.highlights.delete( name );
		}
	}

	/**
	 * @param {import('./textAlignment.js').CueHighlight|null} cueHighlight
	 */
	function show( cueHighlight ) {
		if ( cueHighlight === shownCueHighlight ) {
			return;
		}
		shownCueHighlight = cueHighlight;
		setHighlight( WORD_HIGHLIGHT_NAME, cueHighlight && cueHighlight.word );
		// The cue has a paragraph only when the words of its paragraph do not align.
		setHighlight(
			PARAGRAPH_HIGHLIGHT_NAME,
			cueHighlight && !cueHighlight.word ? cueHighlight.paragraph : null
		);
		const target = cueHighlight && ( cueHighlight.word || cueHighlight.paragraph );
		onRangeChange( target ? createRange( target ) : null );
	}

	function updateHighlight() {
		if ( !isEnabled || isDestroyed ) {
			return;
		}
		const position = getPosition();
		if ( !position ) {
			show( null );
			return;
		}
		// Load the next section early, so its highlights are ready when it starts.
		load( position.index );
		load( position.index + 1 );

		const sectionCaptions = loadedSections.get( position.index );
		if ( !sectionCaptions ) {
			show( null );
			return;
		}
		const cueIndex = findCueIndex( sectionCaptions.wordCues, position.time );
		const cueHighlight = cueIndex >= 0 ? sectionCaptions.cueHighlights[ cueIndex ] : null;
		const target = cueHighlight && ( cueHighlight.word || cueHighlight.paragraph );
		if ( target && !expandedSectionIndexes.has( position.index ) ) {
			// Expand once for each section, so the reader can collapse it again.
			expandedSectionIndexes.add( position.index );
			expandSectionOf( target.startNode || target );
		}
		show( cueHighlight );
	}

	/**
	 * Update the highlight for the current playback position.
	 * Log an error and do not throw it, so that an error does not stop the
	 * updates on every frame or mark a loaded section as failed.
	 * For example, a range throws an error if a script changes the article text.
	 */
	function update() {
		try {
			updateHighlight();
		} catch ( error ) {
			mw.log.warn( 'Read Aloud: unable to update the highlight', error );
		}
	}

	/**
	 * Download and align the captions of a section, once.
	 *
	 * @param {number} index
	 */
	function load( index ) {
		const section = sections[ index ];
		if ( !section || !section.captions || loadingSections.has( index ) ) {
			return;
		}
		const captionsKey = section.captions.key;
		loadingSections.set( index, Promise.all( [
			fetchCues( ttsBaseUri + captionsKey ),
			// Without paragraph captions, the whole section is aligned at once.
			fetchCues( ttsBaseUri + getParagraphCaptionsPath( captionsKey ) ).catch( () => null )
		] ).then( ( [ wordCues, paragraphCues ] ) => {
			if ( isDestroyed ) {
				return;
			}
			const alignment = alignSection( {
				wordCues,
				paragraphCues,
				blocks: findSectionBlocks( contentRoot, sections, index )
			} );
			loadedSections.set( index, { wordCues, cueHighlights: alignment.cues } );
			update();
		} ).catch( ( error ) => {
			loadedSections.set( index, null );
			mw.log.warn( 'Read Aloud: unable to highlight section', section.section_id, error );
		} ) );
	}

	function onFrame() {
		// Request the next frame first, so that the updates continue after an error.
		frameId = win.requestAnimationFrame( onFrame );
		update();
	}

	/** Update the highlight on every frame, e.g., while the audio plays. */
	function start() {
		if ( isEnabled && !isDestroyed && frameId === null ) {
			frameId = win.requestAnimationFrame( onFrame );
		}
	}

	/** Stop the updates on every frame. Keep the current highlight. */
	function stop() {
		if ( frameId !== null ) {
			win.cancelAnimationFrame( frameId );
			frameId = null;
		}
	}

	/** Stop and remove the highlights. */
	function destroy() {
		stop();
		if ( isEnabled ) {
			show( null );
		}
		isDestroyed = true;
	}

	return { update, start, stop, destroy };
}

module.exports = {
	WORD_HIGHLIGHT_NAME,
	PARAGRAPH_HIGHLIGHT_NAME,
	getParagraphCaptionsPath,
	createWordHighlighter
};

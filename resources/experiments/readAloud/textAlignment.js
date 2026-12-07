/**
 * Align WebVTT captions to the words of the wiki article.
 *
 * Spoken text is different from the text on the page.
 * The text-to-speech (TTS) pipeline strips wikitext markup,
 * such as references, and expands numbers and units. For instance:
 * "50 m (164 ft)" becomes "fifty meters (one hundred sixty four feet)".
 *
 * Hence, we cannot map cues to words by position. Instead:
 *
 * 1. If paragraph captions are available, match each spoken paragraph to the
 *    page block that starts with its key (the cue text). Then align words only
 *    inside each matched pair, so an error cannot spread past the end of a
 *    paragraph.
 * 2. Align words in order. Words that are the same on both sides are anchors.
 *    Spoken words between two anchors share the page words between the same
 *    two anchors.
 * 3. If the words of a paragraph do not align well enough, highlight only the
 *    whole paragraph for its cues.
 *
 * This module does not change the DOM. It returns positions that the caller
 * can convert to DOM ranges with `createRange()`.
 */

/**
 * @typedef {import('./captions.js').Cue} Cue
 */

/**
 * @typedef {Object} Token
 * @property {string} text Text of the word as it appears on the page, with punctuation.
 * @property {string} normalized Text to compare with spoken words.
 * @property {Text} startNode Node of the first letter or digit.
 * @property {number} startOffset
 * @property {Text} endNode Node of the last letter or digit.
 * @property {number} endOffset
 */

/**
 * @typedef {Object} RangeSpec
 * @property {Node} startNode
 * @property {number} startOffset
 * @property {Node} endNode
 * @property {number} endOffset
 */

/**
 * @typedef {Object} TokenSpan
 * @property {number} first Index of the first token.
 * @property {number} last Index of the last token.
 */

/**
 * @typedef {Object} WordAlignment
 * @property {Array<TokenSpan|null>} spans One entry for each spoken word.
 *  Null if the word has no matching text on the page.
 * @property {number} matchedCount Number of spoken words that are anchors.
 * @property {number} wordCount Number of spoken words that can be compared.
 * @property {boolean} failed True if the alignment stopped before the end.
 */

/**
 * @typedef {Object} CueHighlight
 * @property {RangeSpec|null} word The page text for the spoken word. If the word has no
 *  page text, this is the page text of the previous word in the same paragraph.
 * @property {Element|null} paragraph The page block for the spoken paragraph.
 *  Set only if the words of the paragraph do not align.
 */

/**
 * @typedef {Object} SectionAlignment
 * @property {CueHighlight[]} cues One entry for each word cue.
 * @property {Array<{blockIndex: number|null, mode: string}>} paragraphs One entry
 *  for each paragraph cue. The mode is 'word', 'paragraph' or 'none'.
 */

const { UNSPOKEN_SELECTOR } = require( './unspokenContent.js' );

/** Elements that end the current word, even without whitespace. */
const WORD_BREAK_TAGS = [
	'BR', 'P', 'DIV', 'LI', 'DT', 'DD', 'TD', 'TH', 'BLOCKQUOTE', 'FIGCAPTION',
	'H1', 'H2', 'H3', 'H4', 'H5', 'H6'
];

/**
 * Maximum number of spoken words to look ahead to find the next anchor.
 * Spoken text is longer than page text, because the TTS pipeline expands
 * numbers and units: "26–30 °C (79–86 °F)" becomes 14 spoken words.
 */
const MAX_SPOKEN_LOOKAHEAD_WORDS = 24;

/** Maximum number of page words to look ahead to find the next anchor. */
const MAX_PAGE_LOOKAHEAD_WORDS = 12;

/** Minimum share of spoken words that must be anchors to use word highlights in a paragraph. */
const MIN_ANCHOR_RATIO = 0.6;

const DIACRITICS_PATTERN = /[\u0300-\u036f]/g;
const NON_WORD_CHARACTERS_PATTERN = /[^\p{L}\p{N}]/gu;
const WORD_CHARACTER_PATTERN = /[\p{L}\p{M}\p{N}]/u;
const WHITESPACE_PATTERN = /\s/;

/**
 * Make a word comparable: remove case, diacritics, and punctuation.
 *
 * @param {string} word
 * @return {string} An empty string if the word has no letters or digits.
 */
function normalizeWord( word ) {
	return word
		.normalize( 'NFKD' )
		.replace( DIACRITICS_PATTERN, '' )
		.toLowerCase()
		.replace( NON_WORD_CHARACTERS_PATTERN, '' );
}

/**
 * Split text into normalized words.
 * Remove words that have no letters or digits.
 *
 * @param {string} text
 * @return {string[]}
 */
function normalizeText( text ) {
	return text.split( /\s+/ ).map( normalizeWord ).filter( Boolean );
}

/**
 * Split the spoken text of an element into words.
 *
 * A word can span more than one text node, for example `<a>Carch</a>arhinus`.
 * Unspoken elements are ignored.
 *
 * @param {Element} element
 * @param {string} [unspokenSelector]
 * @return {Token[]} Words that have letters or digits, in document order.
 */
function tokenizeElement( element, unspokenSelector = UNSPOKEN_SELECTOR ) {
	const doc = element.ownerDocument;
	const view = doc.defaultView;
	const tokens = [];
	let pendingToken = null;

	function endToken() {
		if ( pendingToken ) {
			pendingToken.normalized = normalizeWord( pendingToken.text );
			if ( pendingToken.normalized && pendingToken.startNode ) {
				tokens.push( pendingToken );
			}
			pendingToken = null;
		}
	}

	const walker = doc.createTreeWalker(
		element,
		// eslint-disable-next-line no-bitwise
		view.NodeFilter.SHOW_ELEMENT | view.NodeFilter.SHOW_TEXT,
		{
			acceptNode( node ) {
				const isElement = node.nodeType === view.Node.ELEMENT_NODE;
				if ( isElement && node.matches( unspokenSelector ) ) {
					// Skip the element and its descendants.
					return view.NodeFilter.FILTER_REJECT;
				}
				return view.NodeFilter.FILTER_ACCEPT;
			}
		}
	);

	for ( let node = walker.nextNode(); node; node = walker.nextNode() ) {
		if ( node.nodeType === view.Node.ELEMENT_NODE ) {
			if ( WORD_BREAK_TAGS.includes( node.tagName ) ) {
				endToken();
			}
			continue;
		}
		const text = node.data;
		for ( let offset = 0; offset < text.length; offset++ ) {
			const character = text[ offset ];
			if ( WHITESPACE_PATTERN.test( character ) ) {
				endToken();
				continue;
			}
			if ( !pendingToken ) {
				pendingToken = {
					text: '',
					normalized: '',
					startNode: null,
					startOffset: 0,
					endNode: null,
					endOffset: 0
				};
			}
			pendingToken.text += character;
			// The range covers only letters and digits, so the highlight
			// does not include punctuation such as "(" or ",".
			if ( WORD_CHARACTER_PATTERN.test( character ) ) {
				if ( !pendingToken.startNode ) {
					pendingToken.startNode = node;
					pendingToken.startOffset = offset;
				}
				pendingToken.endNode = node;
				pendingToken.endOffset = offset + 1;
			}
		}
	}
	endToken();

	return tokens;
}

/**
 * Find the next anchor after a mismatch.
 *
 * An anchor is a pair of equal words. To avoid false anchors on common words
 * such as "the", the next pair of words must also be equal, unless one side ends.
 * Prefer the anchor with the fewest skipped words.
 *
 * @param {string[]} spokenWords
 * @param {string[]} pageWords
 * @param {number} spokenIndex
 * @param {number} pageIndex
 * @return {{spokenSkip: number, pageSkip: number}|null}
 */
function findNextAnchor( spokenWords, pageWords, spokenIndex, pageIndex ) {
	const maxDistance = MAX_SPOKEN_LOOKAHEAD_WORDS + MAX_PAGE_LOOKAHEAD_WORDS;
	for ( let distance = 1; distance <= maxDistance; distance++ ) {
		const minSpokenSkip = Math.max( 0, distance - MAX_PAGE_LOOKAHEAD_WORDS );
		const maxSpokenSkip = Math.min( distance, MAX_SPOKEN_LOOKAHEAD_WORDS );
		for ( let spokenSkip = minSpokenSkip; spokenSkip <= maxSpokenSkip; spokenSkip++ ) {
			const pageSkip = distance - spokenSkip;
			const spoken = spokenIndex + spokenSkip;
			const page = pageIndex + pageSkip;
			if ( spoken >= spokenWords.length || page >= pageWords.length ) {
				continue;
			}
			if ( spokenWords[ spoken ] !== pageWords[ page ] ) {
				continue;
			}
			const isLastPair = spoken + 1 >= spokenWords.length || page + 1 >= pageWords.length;
			if ( isLastPair || spokenWords[ spoken + 1 ] === pageWords[ page + 1 ] ) {
				return { spokenSkip, pageSkip };
			}
		}
	}

	return null;
}

/**
 * Align spoken words to page words, in order.
 *
 * @param {string[]} spokenWords Normalized spoken words.
 *  Empty strings are allowed and get a null span.
 * @param {string[]} pageWords Normalized page words. Must not contain empty strings.
 * @return {WordAlignment}
 */
function alignWords( spokenWords, pageWords ) {
	const spans = spokenWords.map( () => null );
	// Positions in `spokenWords` of the words that can be compared.
	const comparableIndexes = [];
	spokenWords.forEach( ( word, index ) => {
		if ( word ) {
			comparableIndexes.push( index );
		}
	} );
	const comparableWords = comparableIndexes.map( ( index ) => spokenWords[ index ] );

	let matchedCount = 0;
	let failed = false;

	/**
	 * Give the page words between two anchors to the spoken words between the same anchors.
	 *
	 * @param {number} spokenStart First comparable spoken word in the gap.
	 * @param {number} spokenEnd One after the last comparable spoken word in the gap.
	 * @param {number} pageStart
	 * @param {number} pageEnd
	 */
	function fillGap( spokenStart, spokenEnd, pageStart, pageEnd ) {
		const spokenCount = spokenEnd - spokenStart;
		const pageCount = pageEnd - pageStart;
		if ( spokenCount <= 0 || pageCount <= 0 ) {
			return;
		}
		for ( let k = 0; k < spokenCount; k++ ) {
			// If the counts are equal, the words are probably different spellings: pair them.
			// Otherwise, all spoken words in the gap share all page words in the gap.
			spans[ comparableIndexes[ spokenStart + k ] ] = spokenCount === pageCount ?
				{ first: pageStart + k, last: pageStart + k } :
				{ first: pageStart, last: pageEnd - 1 };
		}
	}

	let spoken = 0;
	let page = 0;
	while ( spoken < comparableWords.length && page < pageWords.length ) {
		if ( comparableWords[ spoken ] === pageWords[ page ] ) {
			spans[ comparableIndexes[ spoken ] ] = { first: page, last: page };
			matchedCount++;
			spoken++;
			page++;
			continue;
		}
		const anchor = findNextAnchor( comparableWords, pageWords, spoken, page );
		if ( !anchor ) {
			// There is no anchor before the end, or the texts are too different.
			// The code after the loop decides which one it is.
			break;
		}
		fillGap( spoken, spoken + anchor.spokenSkip, page, page + anchor.pageSkip );
		spoken += anchor.spokenSkip;
		page += anchor.pageSkip;
	}

	// If few words remain on both sides, they are a gap at the end.
	// If many spoken words remain, the alignment failed.
	const remainingSpoken = comparableWords.length - spoken;
	const remainingPage = pageWords.length - page;
	if (
		remainingSpoken <= MAX_SPOKEN_LOOKAHEAD_WORDS &&
		remainingPage <= MAX_PAGE_LOOKAHEAD_WORDS
	) {
		fillGap( spoken, comparableWords.length, page, pageWords.length );
	} else {
		failed = remainingSpoken > 0;
	}

	return { spans, matchedCount, wordCount: comparableWords.length, failed };
}

/**
 * Check whether a page block starts with a paragraph key.
 *
 * The key can end in the middle of a word, so its last word only has to be
 * the start of the page word.
 *
 * @param {string[]} blockWords Normalized words of the page block.
 * @param {string[]} keyWords Normalized words of the key.
 * @return {boolean}
 */
function startsWithKey( blockWords, keyWords ) {
	if ( !keyWords.length || blockWords.length < keyWords.length ) {
		return false;
	}

	const lastIndex = keyWords.length - 1;
	for ( let index = 0; index < lastIndex; index++ ) {
		if ( blockWords[ index ] !== keyWords[ index ] ) {
			return false;
		}
	}

	return blockWords[ lastIndex ].startsWith( keyWords[ lastIndex ] );
}

/**
 * Match spoken paragraphs to page blocks, in order.
 *
 * A spoken paragraph matches the next page block that starts with its key.
 * Page blocks that no key matches are skipped, such as a list that the
 * TTS pipeline did not read.
 *
 * @param {string[][]} paragraphKeys Normalized words of the key of each spoken paragraph.
 * @param {string[][]} pageBlocks Normalized words of each page block.
 * @return {Array<number|null>} For each spoken paragraph, the index of its page block, or null.
 */
function matchParagraphs( paragraphKeys, pageBlocks ) {
	let firstFreeBlock = 0;
	return paragraphKeys.map( ( keyWords ) => {
		for ( let blockIndex = firstFreeBlock; blockIndex < pageBlocks.length; blockIndex++ ) {
			if ( startsWithKey( pageBlocks[ blockIndex ], keyWords ) ) {
				firstFreeBlock = blockIndex + 1;
				return blockIndex;
			}
		}
		return null;
	} );
}

/**
 * Convert a span of tokens to a range position.
 *
 * @param {Token[]} tokens
 * @param {TokenSpan} span
 * @return {RangeSpec}
 */
function spanToRangeSpec( tokens, span ) {
	return {
		startNode: tokens[ span.first ].startNode,
		startOffset: tokens[ span.first ].startOffset,
		endNode: tokens[ span.last ].endNode,
		endOffset: tokens[ span.last ].endOffset
	};
}

/**
 * Give the page text of the aligned words to their cues.
 *
 * A word without page text gets the page text of the previous word. Hence, the
 * highlight stays on the last word and does not move or go out.
 *
 * @param {CueHighlight[]} cues
 * @param {number[]} cueIndexes The cue of each spoken word in the alignment.
 * @param {Array<TokenSpan|null>} spans
 * @param {Token[]} tokens The page words of the alignment.
 */
function applyWordSpans( cues, cueIndexes, spans, tokens ) {
	let previousWord = null;
	spans.forEach( ( span, k ) => {
		if ( span ) {
			previousWord = spanToRangeSpec( tokens, span );
		}
		cues[ cueIndexes[ k ] ].word = previousWord;
	} );
}

/**
 * Check whether a word alignment is good enough to show word highlights.
 *
 * @param {WordAlignment} alignment
 * @return {boolean}
 */
function isReliable( alignment ) {
	return !alignment.failed &&
		alignment.wordCount > 0 &&
		alignment.matchedCount / alignment.wordCount >= MIN_ANCHOR_RATIO;
}

/**
 * Align the captions of one section to the blocks of the page that show it.
 *
 * @param {Object} options
 * @param {Cue[]} options.wordCues Word captions of the section.
 * @param {Cue[]|null} [options.paragraphCues] Paragraph captions of the section, if available.
 * @param {Element[]} options.blocks Page blocks of the section in document order,
 *  usually its paragraphs.
 * @param {string} [options.unspokenSelector]
 * @return {SectionAlignment}
 */
function alignSection( {
	wordCues,
	paragraphCues = null,
	blocks,
	unspokenSelector = UNSPOKEN_SELECTOR
} ) {
	const blockTokens = blocks.map( ( block ) => tokenizeElement( block, unspokenSelector ) );
	const spokenWords = wordCues.map( ( cue ) => normalizeWord( cue.text ) );
	const cues = wordCues.map( () => ( { word: null, paragraph: null } ) );

	if ( !paragraphCues || !paragraphCues.length ) {
		// Align the whole section as one paragraph.
		const allTokens = blockTokens.flat();
		const alignment = alignWords( spokenWords, allTokens.map( ( token ) => token.normalized ) );
		// Without paragraph captions, there is no fallback highlight.
		// If the alignment is not reliable, show no highlights.
		if ( !isReliable( alignment ) ) {
			return { cues, paragraphs: [] };
		}
		const allCueIndexes = wordCues.map( ( cue, cueIndex ) => cueIndex );
		applyWordSpans( cues, allCueIndexes, alignment.spans, allTokens );
		return { cues, paragraphs: [] };
	}

	// Give each word cue to the paragraph that is active when the word starts.
	const cueIndexesByParagraph = paragraphCues.map( () => [] );
	let paragraphIndex = -1;
	wordCues.forEach( ( cue, cueIndex ) => {
		while (
			paragraphIndex + 1 < paragraphCues.length &&
			paragraphCues[ paragraphIndex + 1 ].start <= cue.start
		) {
			paragraphIndex++;
		}
		if ( paragraphIndex >= 0 ) {
			cueIndexesByParagraph[ paragraphIndex ].push( cueIndex );
		}
	} );

	// The text of a paragraph cue is a key: the start of the paragraph on the page.
	const blockIndexes = matchParagraphs(
		paragraphCues.map( ( cue ) => normalizeText( cue.text ) ),
		blockTokens.map( ( tokens ) => tokens.map( ( token ) => token.normalized ) )
	);

	const paragraphs = cueIndexesByParagraph.map( ( cueIndexes, index ) => {
		const blockIndex = blockIndexes[ index ];
		if ( blockIndex === null ) {
			return { blockIndex, mode: 'none' };
		}

		const tokens = blockTokens[ blockIndex ];
		const alignment = alignWords(
			cueIndexes.map( ( cueIndex ) => spokenWords[ cueIndex ] ),
			tokens.map( ( token ) => token.normalized )
		);
		if ( !isReliable( alignment ) ) {
			cueIndexes.forEach( ( cueIndex ) => {
				cues[ cueIndex ].paragraph = blocks[ blockIndex ];
			} );
			return { blockIndex, mode: 'paragraph' };
		}
		applyWordSpans( cues, cueIndexes, alignment.spans, tokens );
		return { blockIndex, mode: 'word' };
	} );

	return { cues, paragraphs };
}

/**
 * Create a DOM range from a range position or an element.
 *
 * @param {RangeSpec|Element} target
 * @return {Range}
 */
function createRange( target ) {
	if ( target.nodeType !== undefined ) {
		const elementRange = target.ownerDocument.createRange();
		elementRange.selectNodeContents( target );
		return elementRange;
	}
	const wordRange = target.startNode.ownerDocument.createRange();
	wordRange.setStart( target.startNode, target.startOffset );
	wordRange.setEnd( target.endNode, target.endOffset );

	return wordRange;
}

module.exports = {
	normalizeWord,
	normalizeText,
	tokenizeElement,
	alignWords,
	matchParagraphs,
	alignSection,
	createRange
};

/* global __dirname */
const fs = require( 'fs' );
const path = require( 'path' );
const { parseVtt } = require( '../../resources/experiments/readAloud/captions.js' );
const {
	normalizeWord,
	normalizeText,
	tokenizeElement,
	alignWords,
	matchParagraphs,
	alignSection,
	createRange
} = require( '../../resources/experiments/readAloud/textAlignment.js' );

const FIXTURES = path.join( __dirname, 'files/readAloud/silkyShark' );

function readFixture( name ) {
	// eslint-disable-next-line security/detect-non-literal-fs-filename
	return fs.readFileSync( path.join( FIXTURES, name ), 'utf8' );
}

function rangeText( target ) {
	return target ? createRange( target ).toString() : null;
}

describe( 'normalizeWord', () => {
	it.each( [
		[ 'The', 'the' ],
		[ '(Carcharhinus', 'carcharhinus' ],
		[ 'falciformis),', 'falciformis' ],
		[ 'sickle-shaped', 'sickleshaped' ],
		[ 'Müller', 'muller' ],
		[ '2.5', '25' ],
		[ '—', '' ],
		[ '公元508年', '公元508年' ]
	] )( 'normalizes %p to %p', ( word, expected ) => {
		expect( normalizeWord( word ) ).toBe( expected );
	} );
} );

describe( 'normalizeText', () => {
	it( 'splits text into words and removes words without letters or digits', () => {
		expect( normalizeText( ' The shark — a fish. ' ) ).toEqual( [ 'the', 'shark', 'a', 'fish' ] );
	} );
} );

describe( 'tokenizeElement', () => {
	function tokenize( html ) {
		document.body.innerHTML = `<p>${ html }</p>`;
		return tokenizeElement( document.querySelector( 'p' ) );
	}

	it( 'splits text on whitespace, including non-breaking spaces', () => {
		expect( tokenize( 'silky shark\u00A050 m' ).map( ( token ) => token.text ) )
			.toEqual( [ 'silky', 'shark', '50', 'm' ] );
	} );

	it( 'joins a word that spans more than one node', () => {
		const tokens = tokenize( '<a>Carch</a>arhinus is' );
		expect( tokens.map( ( token ) => token.normalized ) ).toEqual( [ 'carcharhinus', 'is' ] );
		expect( rangeText( tokens[ 0 ] ) ).toBe( 'Carcharhinus' );
	} );

	it( 'leaves punctuation out of the range', () => {
		const tokens = tokenize( '(<i>Carcharhinus falciformis</i>), also' );
		expect( tokens.map( rangeText ) ).toEqual( [ 'Carcharhinus', 'falciformis', 'also' ] );
	} );

	it( 'skips references, edit links and math', () => {
		const tokens = tokenize(
			'skin.<sup class="reference">[1]</sup> It ' +
			'<span class="mw-editsection">edit</span>' +
			'<span class="mwe-math-element">x^2</span> swims'
		);
		expect( tokens.map( ( token ) => token.normalized ) ).toEqual( [ 'skin', 'it', 'swims' ] );
	} );

	it( 'ends a word at a line break', () => {
		expect( tokenize( 'one<br>two' ).map( ( token ) => token.normalized ) ).toEqual( [ 'one', 'two' ] );
	} );

	it( 'skips tokens without letters or digits', () => {
		expect( tokenize( 'a — b' ).map( ( token ) => token.normalized ) ).toEqual( [ 'a', 'b' ] );
	} );
} );

describe( 'alignWords', () => {
	it( 'matches equal texts word by word', () => {
		const alignment = alignWords( [ 'a', 'b', 'c' ], [ 'a', 'b', 'c' ] );
		expect( alignment.spans ).toEqual( [
			{ first: 0, last: 0 },
			{ first: 1, last: 1 },
			{ first: 2, last: 2 }
		] );
		expect( alignment.matchedCount ).toBe( 3 );
		expect( alignment.failed ).toBe( false );
	} );

	it( 'gives all page words in a gap to all spoken words in the gap', () => {
		const spoken = normalizeText( 'down to fifty meters (one hundred sixty four feet). The silky shark' );
		const page = normalizeText( 'down to 50 m (164 ft). The silky shark' );
		const alignment = alignWords( spoken, page );
		// "fifty" ... "feet" share "50 m 164 ft".
		for ( let index = 2; index <= 8; index++ ) {
			expect( alignment.spans[ index ] ).toEqual( { first: 2, last: 5 } );
		}
		expect( alignment.spans[ 9 ] ).toEqual( { first: 6, last: 6 } );
		expect( alignment.failed ).toBe( false );
	} );

	it( 'finds the next anchor after a long expansion of numbers', () => {
		const spoken = normalizeText(
			'of three point five meters (eleven feet) and three hundred forty six kilograms ' +
			'(seven hundred sixty three pounds), respectively. Females grow larger'
		);
		const page = normalizeText( 'of 3.5 m (11 ft) and 346 kg (763 lb), respectively. Females grow larger' );
		const alignment = alignWords( spoken, page );
		expect( alignment.failed ).toBe( false );
		expect( alignment.spans[ spoken.indexOf( 'respectively' ) ] )
			.toEqual( { first: page.indexOf( 'respectively' ), last: page.indexOf( 'respectively' ) } );
	} );

	it( 'pairs words one to one when a gap has the same length on both sides', () => {
		const alignment = alignWords( [ 'the', 'colour', 'grey', 'is', 'nice' ], [ 'the', 'color', 'gray', 'is', 'nice' ] );
		expect( alignment.spans[ 1 ] ).toEqual( { first: 1, last: 1 } );
		expect( alignment.spans[ 2 ] ).toEqual( { first: 2, last: 2 } );
	} );

	it( 'fills a gap at the end', () => {
		const alignment = alignWords( [ 'in', 'twenty', 'seventeen' ], [ 'in', '2017' ] );
		expect( alignment.spans ).toEqual( [
			{ first: 0, last: 0 },
			{ first: 1, last: 1 },
			{ first: 1, last: 1 }
		] );
		expect( alignment.failed ).toBe( false );
	} );

	it( 'does not anchor on a single common word', () => {
		// "the" is in both texts, but the next words are different, so it is not an anchor.
		const alignment = alignWords( [ 'x', 'the', 'a', 'end', 'now' ], [ 'y', 'the', 'b', 'end', 'now' ] );
		expect( alignment.spans[ 3 ] ).toEqual( { first: 3, last: 3 } );
		expect( alignment.matchedCount ).toBe( 2 );
	} );

	it( 'gives no span to spoken words without letters or digits', () => {
		const alignment = alignWords( [ 'a', '', 'b' ], [ 'a', 'b' ] );
		expect( alignment.spans ).toEqual( [ { first: 0, last: 0 }, null, { first: 1, last: 1 } ] );
	} );

	it( 'fails when the texts are different', () => {
		const spoken = normalizeText( 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen' );
		const page = normalizeText( 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi omicron' );
		expect( alignWords( spoken, page ).failed ).toBe( true );
	} );
} );

describe( 'matchParagraphs', () => {
	it( 'matches each key to the page block that starts with it', () => {
		expect( matchParagraphs(
			[ [ 'a', 'b' ], [ 'c', 'd' ] ],
			[ [ 'a', 'b', 'x' ], [ 'c', 'd', 'y' ] ]
		) ).toEqual( [ 0, 1 ] );
	} );

	it( 'accepts a key that ends in the middle of a word', () => {
		expect( matchParagraphs( [ [ 'gray', 'whaler', 'sha' ] ], [ [ 'gray', 'whaler', 'shark' ] ] ) )
			.toEqual( [ 0 ] );
	} );

	it( 'matches only the start of a page block', () => {
		expect( matchParagraphs( [ [ 'b', 'c' ] ], [ [ 'a', 'b', 'c' ] ] ) ).toEqual( [ null ] );
	} );

	it( 'does not match a key that is longer than the page block', () => {
		expect( matchParagraphs( [ [ 'a', 'b', 'c' ] ], [ [ 'a', 'b' ] ] ) ).toEqual( [ null ] );
	} );

	it( 'does not match an empty key', () => {
		expect( matchParagraphs( [ [] ], [ [ 'a' ] ] ) ).toEqual( [ null ] );
	} );

	it( 'skips a page block that is not spoken', () => {
		expect( matchParagraphs(
			[ [ 'a', 'b' ], [ 'c', 'd' ] ],
			[ [ 'a', 'b' ], [ 'x', 'y' ], [ 'c', 'd' ] ]
		) ).toEqual( [ 0, 2 ] );
	} );

	it( 'skips a spoken paragraph that is not on the page', () => {
		expect( matchParagraphs(
			[ [ 'a', 'b' ], [ 'x', 'y' ], [ 'c', 'd' ] ],
			[ [ 'a', 'b' ], [ 'c', 'd' ] ]
		) ).toEqual( [ 0, null, 1 ] );
	} );

	it( 'matches page blocks in order only', () => {
		expect( matchParagraphs(
			[ [ 'c', 'd' ], [ 'a', 'b' ] ],
			[ [ 'a', 'b' ], [ 'c', 'd' ] ]
		) ).toEqual( [ 1, null ] );
	} );
} );

describe( 'alignSection with the Silky shark lead', () => {
	let wordCues;
	let paragraphCues;
	let blocks;

	beforeEach( () => {
		document.body.innerHTML = readFixture( 'lead.html' );
		blocks = Array.from( document.querySelectorAll( 'p' ) );
		wordCues = parseVtt( readFixture( 'lead.vtt' ) );
		paragraphCues = parseVtt( readFixture( 'lead.paragraphs.vtt' ) );
	} );

	function expectAllWordsHighlighted( alignment ) {
		const missingWords = alignment.cues
			.map( ( cue, index ) => ( cue.word ? null : wordCues[ index ].text ) )
			.filter( Boolean );
		expect( missingWords ).toEqual( [] );
	}

	function findCue( text, occurrence = 0 ) {
		return wordCues.map( ( cue, index ) => ( { cue, index } ) )
			.filter( ( entry ) => entry.cue.text === text )[ occurrence ].index;
	}

	it( 'highlights every word with paragraph captions', () => {
		const alignment = alignSection( { wordCues, paragraphCues, blocks } );
		expect( alignment.paragraphs ).toEqual( [
			{ blockIndex: 0, mode: 'word' },
			{ blockIndex: 1, mode: 'word' },
			{ blockIndex: 2, mode: 'word' }
		] );
		expectAllWordsHighlighted( alignment );
		// A paragraph whose words align gets no paragraph highlight.
		alignment.cues.forEach( ( cue ) => expect( cue.paragraph ).toBeNull() );
	} );

	it( 'keeps the previous word for a spoken word without page text', () => {
		// "—" has no letters or digits, so it cannot be aligned.
		const dashIndex = findCue( 'silky' ) + 1;
		wordCues[ dashIndex ].text = '—';
		const alignment = alignSection( { wordCues, paragraphCues, blocks } );
		expect( alignment.paragraphs[ 0 ].mode ).toBe( 'word' );
		expect( rangeText( alignment.cues[ dashIndex ].word ) ).toBe( 'silky' );
		expect( alignment.cues[ dashIndex ].paragraph ).toBeNull();
	} );

	it( 'highlights every word without paragraph captions', () => {
		expectAllWordsHighlighted( alignSection( { wordCues, blocks } ) );
	} );

	it( 'highlights nothing without paragraph captions when the words do not align', () => {
		// Replace the spoken words after the first paragraph with unrelated words.
		wordCues.forEach( ( cue ) => {
			if ( cue.start >= paragraphCues[ 1 ].start ) {
				cue.text = 'lorem';
			}
		} );
		const alignment = alignSection( { wordCues, blocks } );
		expect( alignment.paragraphs ).toEqual( [] );
		alignment.cues.forEach( ( cue ) => {
			expect( cue.word ).toBeNull();
			expect( cue.paragraph ).toBeNull();
		} );
	} );

	it( 'highlights the page text of spoken words', () => {
		const alignment = alignSection( { wordCues, paragraphCues, blocks } );
		const highlightOf = ( text, occurrence ) => rangeText( alignment.cues[ findCue( text, occurrence ) ].word );
		expect( highlightOf( '(Carcharhinus' ) ).toBe( 'Carcharhinus' );
		expect( highlightOf( 'sickle-shaped' ) ).toBe( 'sickle-shaped' );
		// The page uses non-breaking spaces between numbers and units.
		expect( highlightOf( 'fifty' ) ).toBe( '50\u00A0m (164\u00A0ft' );
		expect( highlightOf( 'feet).' ) ).toBe( '50\u00A0m (164\u00A0ft' );
		expect( highlightOf( 'point' ) ).toBe( '2.5\u00A0m (8\u00A0ft 2' );
		expect( highlightOf( 'seventeen.' ) ).toBe( '2017' );
	} );

	it( 'falls back to the paragraph when its words do not align', () => {
		// Replace the spoken words of the second paragraph with unrelated words.
		wordCues.forEach( ( cue ) => {
			if ( cue.start >= paragraphCues[ 1 ].start && cue.start < paragraphCues[ 2 ].start ) {
				cue.text = 'lorem';
			}
		} );
		const alignment = alignSection( { wordCues, paragraphCues, blocks } );
		expect( alignment.paragraphs.map( ( paragraph ) => paragraph.mode ) )
			.toEqual( [ 'word', 'paragraph', 'word' ] );
		const highlight = alignment.cues.find(
			( entry, index ) => wordCues[ index ].start >= paragraphCues[ 1 ].start
		);
		expect( highlight.word ).toBeNull();
		expect( highlight.paragraph ).toBe( blocks[ 1 ] );
	} );

	it( 'highlights nothing for a paragraph whose key is not on the page', () => {
		paragraphCues[ 1 ].text = 'A key that no page block starts with';
		const alignment = alignSection( { wordCues, paragraphCues, blocks } );
		expect( alignment.paragraphs[ 1 ] ).toEqual( { blockIndex: null, mode: 'none' } );
		expect( alignment.paragraphs[ 2 ] ).toEqual( { blockIndex: 2, mode: 'word' } );
	} );

	it( 'ignores citation markers when it matches a key', () => {
		blocks[ 0 ].firstChild.after( Object.assign( document.createElement( 'sup' ), {
			className: 'reference',
			textContent: '[1]'
		} ) );
		const alignment = alignSection( { wordCues, paragraphCues, blocks } );
		expect( alignment.paragraphs[ 0 ] ).toEqual( { blockIndex: 0, mode: 'word' } );
	} );

	it( 'skips a page block that is not spoken', () => {
		const list = document.createElement( 'ul' );
		list.innerHTML = '<li>A list that the TTS pipeline does not read</li>';
		blocks[ 0 ].after( list );
		const alignment = alignSection( {
			wordCues,
			paragraphCues,
			blocks: [ blocks[ 0 ], list, blocks[ 1 ], blocks[ 2 ] ]
		} );
		expect( alignment.paragraphs.map( ( paragraph ) => paragraph.blockIndex ) ).toEqual( [ 0, 2, 3 ] );
		expectAllWordsHighlighted( alignment );
	} );

	it( 'highlights nothing for a spoken paragraph that is not on the page', () => {
		const alignment = alignSection( { wordCues, paragraphCues, blocks: [ blocks[ 0 ], blocks[ 2 ] ] } );
		expect( alignment.paragraphs[ 1 ] ).toEqual( { blockIndex: null, mode: 'none' } );
		const cue = alignment.cues[ findCue( 'inquisitive,' ) ];
		expect( cue.word ).toBeNull();
		expect( cue.paragraph ).toBeNull();
	} );
} );

describe( 'createRange', () => {
	it( 'selects the contents of an element', () => {
		document.body.innerHTML = '<p>Some <b>text</b></p>';
		expect( createRange( document.querySelector( 'p' ) ).toString() ).toBe( 'Some text' );
	} );
} );

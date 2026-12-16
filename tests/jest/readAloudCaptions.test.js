/* global __dirname */
const fs = require( 'fs' );
const path = require( 'path' );
const {
	parseTimestamp,
	parseVtt,
	findCueIndex
} = require( '../../resources/experiments/readAloud/captions.js' );

const FIXTURES = path.join( __dirname, 'files/readAloud/silkyShark' );

function readFixture( name ) {
	// eslint-disable-next-line security/detect-non-literal-fs-filename
	return fs.readFileSync( path.join( FIXTURES, name ), 'utf8' );
}

describe( 'parseTimestamp', () => {
	it( 'parses hours, minutes, seconds and milliseconds', () => {
		expect( parseTimestamp( '01:02:03.456' ) ).toBeCloseTo( 3723.456 );
	} );
	it( 'parses timestamps without hours', () => {
		expect( parseTimestamp( '02:03.456' ) ).toBeCloseTo( 123.456 );
	} );
	it( 'accepts more than two digits for hours', () => {
		expect( parseTimestamp( '100:00:00.000' ) ).toBe( 360000 );
	} );
	it.each( [
		[ '' ],
		[ '1:02.000' ],
		[ '00:60:00.000' ],
		[ '00:00:60.000' ],
		[ '00:00:01.0' ],
		[ '00:00:01,000' ]
	] )( 'rejects %p', ( timestamp ) => {
		expect( parseTimestamp( timestamp ) ).toBeNull();
	} );
} );

describe( 'parseVtt', () => {
	it( 'parses the word captions of the Silky shark lead section', () => {
		const cues = parseVtt( readFixture( 'lead.vtt' ) );
		expect( cues ).toHaveLength( 461 );
		expect( cues[ 0 ] ).toEqual( { start: 0.04, end: 0.1, text: 'The' } );
		expect( cues[ 3 ].text ).toBe( '(Carcharhinus' );
		expect( cues[ 460 ].text ).toBe( 'seventeen.' );
	} );

	it( 'parses the paragraph captions of the Silky shark lead section', () => {
		const cues = parseVtt( readFixture( 'lead.paragraphs.vtt' ) );
		expect( cues ).toHaveLength( 3 );
		expect( cues[ 1 ].start ).toBeCloseTo( 60.085 );
		// The text is a key: the first 120 characters of the paragraph.
		expect( cues[ 1 ].text ).toMatch( /^With prey often scarce/ );
		expect( cues[ 1 ].text ).toHaveLength( 120 );
	} );

	it( 'joins text lines', () => {
		const cues = parseVtt( 'WEBVTT\n\n00:00.000 --> 00:01.000\nfirst line\nsecond line\n' );
		expect( cues ).toEqual( [ { start: 0, end: 1, text: 'first line second line' } ] );
	} );

	it( 'handles CRLF line endings, a byte order mark and a header text', () => {
		const cues = parseVtt( '\uFEFFWEBVTT - captions\r\n\r\n00:00.500 --> 00:01.000\r\nword\r\n' );
		expect( cues ).toEqual( [ { start: 0.5, end: 1, text: 'word' } ] );
	} );

	it( 'skips cues with invalid timings', () => {
		const cues = parseVtt( [
			'WEBVTT',
			'',
			'00:02.000 --> 00:01.000',
			'ends before it starts',
			'',
			'00:00.000 --> broken',
			'broken',
			'',
			'00:03.000 --> 00:04.000',
			'valid'
		].join( '\n' ) );
		expect( cues.map( ( cue ) => cue.text ) ).toEqual( [ 'valid' ] );
	} );

	it( 'sorts cues by start time', () => {
		const cues = parseVtt( 'WEBVTT\n\n00:02.000 --> 00:03.000\nsecond\n\n00:00.000 --> 00:01.000\nfirst' );
		expect( cues.map( ( cue ) => cue.text ) ).toEqual( [ 'first', 'second' ] );
	} );

	it.each( [
		[ '' ],
		[ 'not a caption file' ],
		[ 'WEBVTTX\n\n00:00.000 --> 00:01.000\nword' ],
		[ null ]
	] )( 'returns no cues for %p', ( text ) => {
		expect( parseVtt( text ) ).toEqual( [] );
	} );
} );

describe( 'findCueIndex', () => {
	const cues = [
		{ start: 1, end: 2 },
		{ start: 3, end: 4 },
		{ start: 5, end: 6 }
	];

	it( 'returns -1 before the first cue', () => {
		expect( findCueIndex( cues, 0.5 ) ).toBe( -1 );
	} );
	it( 'returns the active cue', () => {
		expect( findCueIndex( cues, 3 ) ).toBe( 1 );
		expect( findCueIndex( cues, 3.5 ) ).toBe( 1 );
	} );
	it( 'returns the previous cue in a silence', () => {
		expect( findCueIndex( cues, 2.5 ) ).toBe( 0 );
	} );
	it( 'returns the last cue after the end', () => {
		expect( findCueIndex( cues, 100 ) ).toBe( 2 );
	} );
	it( 'returns -1 when there are no cues', () => {
		expect( findCueIndex( [], 1 ) ).toBe( -1 );
	} );
} );

/* global __dirname */
const fs = require( 'fs' );
const path = require( 'path' );
const { flushPromises } = require( '@vue/test-utils' );
const {
	WORD_HIGHLIGHT_NAME,
	PARAGRAPH_HIGHLIGHT_NAME,
	getParagraphCaptionsPath,
	createWordHighlighter
} = require( '../../resources/experiments/readAloud/wordHighlighter.js' );

const FIXTURES = path.join( __dirname, 'files/readAloud/silkyShark' );
const TTS_BASE_URI = 'https://tts.test/';

function readFixture( name ) {
	// eslint-disable-next-line security/detect-non-literal-fs-filename
	return fs.readFileSync( path.join( FIXTURES, name ), 'utf8' );
}

/**
 * Make a window with a fake CSS Custom Highlight API. jsdom does not have it.
 *
 * @return {Object}
 */
function createWindow() {
	const highlights = new Map();
	const frames = new Map();
	let frameId = 0;
	return {
		CSS: { highlights },
		Highlight: class {
			constructor( range ) {
				this.text = range.toString();
			}
		},
		requestAnimationFrame: jest.fn( ( callback ) => {
			frames.set( ++frameId, callback );
			return frameId;
		} ),
		cancelAnimationFrame: jest.fn( ( id ) => frames.delete( id ) ),
		runFrame() {
			const callbacks = [ ...frames.values() ];
			frames.clear();
			callbacks.forEach( ( callback ) => callback() );
		},
		frames
	};
}

function highlightText( win, name ) {
	const highlight = win.CSS.highlights.get( name );
	return highlight ? highlight.text : null;
}

describe( 'getParagraphCaptionsPath', () => {
	it( 'replaces the extension of the word captions', () => {
		expect( getParagraphCaptionsPath( 'enwiki/354917/1368921270/lead.vtt' ) )
			.toBe( 'enwiki/354917/1368921270/lead.paragraphs.vtt' );
	} );
} );

describe( 'createWordHighlighter', () => {
	const sections = [ {
		// eslint-disable-next-line camelcase
		section_id: 'lead',
		title: 'Lead',
		level: 1,
		captions: { key: 'lead.vtt' }
	} ];
	let win;
	let position;
	let files;

	beforeEach( () => {
		document.body.innerHTML = `<div class="mw-parser-output">${ readFixture( 'lead.html' ) }</div>`;
		win = createWindow();
		position = { index: 0, time: 0.2 };
		files = {
			[ TTS_BASE_URI + 'lead.vtt' ]: readFixture( 'lead.vtt' ),
			[ TTS_BASE_URI + 'lead.paragraphs.vtt' ]: readFixture( 'lead.paragraphs.vtt' )
		};
		global.fetch = jest.fn( ( url ) => Promise.resolve( {
			ok: url in files,
			text: () => Promise.resolve( files[ url ] )
		} ) );
		jest.spyOn( mw.log, 'warn' ).mockImplementation( () => {} );
	} );

	afterEach( () => {
		delete global.fetch;
		jest.restoreAllMocks();
	} );

	function create( options = {} ) {
		return createWordHighlighter( Object.assign( {
			ttsBaseUri: TTS_BASE_URI,
			sections,
			contentRoot: document.querySelector( '.mw-parser-output' ),
			getPosition: () => position,
			win
		}, options ) );
	}

	it( 'highlights the spoken word after the captions load', async () => {
		const highlighter = create();
		highlighter.update();
		expect( global.fetch ).toHaveBeenCalledWith( TTS_BASE_URI + 'lead.vtt' );
		expect( global.fetch ).toHaveBeenCalledWith( TTS_BASE_URI + 'lead.paragraphs.vtt' );
		await flushPromises();
		// Cue 2 of lead.vtt: "silky", from 0.18 to 0.5 seconds.
		expect( highlightText( win, WORD_HIGHLIGHT_NAME ) ).toBe( 'silky' );
		expect( highlightText( win, PARAGRAPH_HIGHLIGHT_NAME ) ).toBeNull();
	} );

	it( 'reports the aligned range and clears it when playback has no position', async () => {
		const onRangeChange = jest.fn();
		const highlighter = create( { onRangeChange } );
		highlighter.update();
		await flushPromises();
		expect( onRangeChange.mock.calls[ 0 ][ 0 ].toString() ).toBe( 'silky' );
		highlighter.update();
		expect( onRangeChange ).toHaveBeenCalledTimes( 1 );
		position = null;
		highlighter.update();
		expect( onRangeChange ).toHaveBeenLastCalledWith( null );
		highlighter.destroy();
	} );

	it( 'follows the playback on every frame while started', async () => {
		const highlighter = create();
		highlighter.update();
		await flushPromises();
		highlighter.start();
		position = { index: 0, time: 1.5 };
		win.runFrame();
		expect( highlightText( win, WORD_HIGHLIGHT_NAME ) ).toBe( 'Carcharhinus' );
		highlighter.stop();
		expect( win.frames.size ).toBe( 0 );
	} );

	it( 'downloads the captions of a section only once', async () => {
		const highlighter = create();
		highlighter.update();
		highlighter.update();
		await flushPromises();
		highlighter.update();
		expect( global.fetch ).toHaveBeenCalledTimes( 2 );
	} );

	it( 'aligns without paragraph captions when they are missing', async () => {
		delete files[ TTS_BASE_URI + 'lead.paragraphs.vtt' ];
		const highlighter = create();
		highlighter.update();
		await flushPromises();
		expect( highlightText( win, WORD_HIGHLIGHT_NAME ) ).toBe( 'silky' );
	} );

	it( 'highlights the paragraph when its words do not align', async () => {
		// Replace every spoken word with an unrelated word.
		files[ TTS_BASE_URI + 'lead.vtt' ] = files[ TTS_BASE_URI + 'lead.vtt' ]
			.replace( /^(?!WEBVTT)(?!\d\d:)(\S.*)$/gm, 'lorem' );
		const onRangeChange = jest.fn();
		const highlighter = create( { onRangeChange } );
		highlighter.update();
		await flushPromises();
		expect( onRangeChange.mock.calls[ 0 ][ 0 ].toString() ).toMatch( /^The silky shark/ );
		expect( highlightText( win, WORD_HIGHLIGHT_NAME ) ).toBeNull();
		expect( highlightText( win, PARAGRAPH_HIGHLIGHT_NAME ) ).toMatch( /^The silky shark/ );
	} );

	it( 'highlights nothing when the word captions fail to load', async () => {
		delete files[ TTS_BASE_URI + 'lead.vtt' ];
		const highlighter = create();
		highlighter.update();
		await flushPromises();
		expect( win.CSS.highlights.size ).toBe( 0 );
		expect( mw.log.warn ).toHaveBeenCalled();
	} );

	it( 'keeps the loaded captions when the highlight fails', async () => {
		win.Highlight = class {
			constructor() {
				throw new Error( 'IndexSizeError' );
			}
		};
		const highlighter = create();
		highlighter.update();
		await flushPromises();
		expect( mw.log.warn ).toHaveBeenCalledWith(
			'Read Aloud: unable to update the highlight', expect.any( Error )
		);
		expect( mw.log.warn ).not.toHaveBeenCalledWith(
			'Read Aloud: unable to highlight section', expect.anything(), expect.anything()
		);
	} );

	it( 'continues the updates on every frame after an error', async () => {
		const highlighter = create();
		highlighter.update();
		await flushPromises();
		const WorkingHighlight = win.Highlight;
		win.Highlight = class {
			constructor() {
				throw new Error( 'IndexSizeError' );
			}
		};
		highlighter.start();
		position = { index: 0, time: 1.5 };
		expect( () => win.runFrame() ).not.toThrow();
		expect( win.frames.size ).toBe( 1 );
		win.Highlight = WorkingHighlight;
		position = { index: 0, time: 0.2 };
		win.runFrame();
		expect( highlightText( win, WORD_HIGHLIGHT_NAME ) ).toBe( 'silky' );
		highlighter.stop();
	} );

	it( 'removes the highlights when it is destroyed', async () => {
		const highlighter = create();
		highlighter.update();
		await flushPromises();
		highlighter.start();
		highlighter.destroy();
		expect( win.CSS.highlights.size ).toBe( 0 );
		expect( win.frames.size ).toBe( 0 );
		highlighter.update();
		expect( win.CSS.highlights.size ).toBe( 0 );
	} );

	it( 'removes the highlights when there is no playback position', async () => {
		const highlighter = create();
		highlighter.update();
		await flushPromises();
		position = null;
		highlighter.update();
		expect( win.CSS.highlights.size ).toBe( 0 );
	} );

	it( 'does nothing when the browser does not support highlights', () => {
		delete win.CSS;
		const highlighter = create();
		highlighter.update();
		highlighter.start();
		expect( global.fetch ).not.toHaveBeenCalled();
		expect( win.requestAnimationFrame ).not.toHaveBeenCalled();
	} );
} );

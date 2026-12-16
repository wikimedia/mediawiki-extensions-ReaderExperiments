const { mount, flushPromises } = require( '@vue/test-utils' );
const { nextTick } = require( 'vue' );
const { CdxMessage, CdxPopover } = require( '@wikimedia/codex' );

// Mock before requiring App because jest.mock is not hoisted in plain .js tests here.
const mockResume = jest.fn();
jest.mock( '../../resources/experiments/readAloud/followReading.js', () => ( {
	followReading: () => ( { update: () => {}, resume: mockResume, destroy: () => {} } )
} ) );

const App = require( '../../resources/experiments/readAloud/App.vue' );
const SEEN_KEY = 'mw.readerExperiments.readAloud.coachMarkSeen';

describe( 'Read aloud entry point', () => {
	let wrapper;
	let teleportTarget;
	let frames;
	beforeEach( () => {
		frames = new Map();
		let frameId = 0;
		jest.spyOn( window, 'requestAnimationFrame' ).mockImplementation( ( callback ) => {
			frames.set( ++frameId, callback );
			return frameId;
		} );
		jest.spyOn( window, 'cancelAnimationFrame' ).mockImplementation( ( id ) => frames.delete( id ) );
		jest.spyOn( window.HTMLMediaElement.prototype, 'pause' ).mockImplementation( () => {} );
		const storage = new Map();
		// Core's createMwApp provides the teleport target, which the toolbar renders into.
		teleportTarget = document.createElement( 'div' );
		document.body.appendChild( teleportTarget );
		mw.storage = {
			get: jest.fn( ( key ) => storage.get( key ) || null ),
			set: jest.fn( ( key, value ) => storage.set( key, value ) )
		};
		global.fetch = ( path ) => Promise.resolve( {
			ok: true,
			// eslint-disable-next-line security/detect-non-literal-require
			json: () => Promise.resolve( require( path ) )
		} );
	} );
	afterEach( () => {
		wrapper.unmount();
		teleportTarget.remove();
		jest.restoreAllMocks();
	} );

	async function paint() {
		const callbacks = [ ...frames.values() ];
		frames.clear();
		callbacks.forEach( ( callback ) => callback() );
		await nextTick();
	}

	async function render( settle = true ) {
		wrapper = mount( App, {
			props: {
				ttsBaseUri: './files/readAloud/tts-v2/',
				manifestPath: 'manifest.json',
				audioArticlesUrl: ''
			},
			attachTo: document.body,
			global: { provide: { CdxTeleportTarget: teleportTarget } }
		} );
		await nextTick();
		if ( settle ) {
			await paint();
			await paint();
		}
	}

	test( 'waits for the toolbar styles to paint before opening or recording a view', async () => {
		await render( false );
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( false );
		await paint();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( false );
		expect( mw.storage.set ).not.toHaveBeenCalled();
		await paint();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( true );
	} );

	test( 'starting before onboarding opens cancels the pending coach mark', async () => {
		await render( false );
		await wrapper.get( 'button' ).trigger( 'click' );
		await paint();
		await paint();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( false );
		expect( mw.storage.set ).toHaveBeenCalledWith( SEEN_KEY, '1' );
	} );

	test( 'shows once and persists viewing without a dismissal', async () => {
		await render();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( true );
		expect( mw.storage.set ).toHaveBeenCalledWith( SEEN_KEY, '1' );
		wrapper.unmount();
		await render();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( false );
	} );

	test( 'dismissal closes the coach mark and prevents it on later visits', async () => {
		await render();
		document.querySelector( '[aria-label="readerexperiments-readaloud-dismiss"]' ).click();
		await nextTick();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( false );
		wrapper.unmount();
		await render();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( false );
	} );

	test.each( [ 'speaker', 'primary' ] )( '%s starts reading and closes onboarding', async ( entry ) => {
		await render();
		if ( entry === 'speaker' ) {
			await wrapper.get( 'button' ).trigger( 'click' );
		} else {
			document.querySelector( '.cdx-popover__footer__primary-action' ).click();
			await nextTick();
		}
		await flushPromises();
		expect( mw.hook ).toHaveBeenCalledWith( 'ext.readerExperiments.readAloud.start' );
		expect( mw.hook().fire ).toHaveBeenCalled();
		expect( wrapper.findComponent( CdxPopover ).props( 'open' ) ).toBe( false );
	} );

	test( 'speaker closes and reopens the player', async () => {
		await render();
		const speaker = wrapper.get( 'button' );
		await speaker.trigger( 'click' );
		await flushPromises();
		expect( wrapper.vm.isVisible ).toBe( true );
		await speaker.trigger( 'click' );
		expect( wrapper.vm.isVisible ).toBe( false );
		expect( wrapper.vm.audioSet ).toEqual( [] );
		await speaker.trigger( 'click' );
		await flushPromises();
		expect( wrapper.vm.isVisible ).toBe( true );
	} );

	test( 'speaker toggles the unavailable dialog', async () => {
		await render();
		await wrapper.setProps( { manifestPath: null } );
		const speaker = wrapper.get( 'button' );
		await speaker.trigger( 'click' );
		expect( wrapper.vm.showUnavailable ).toBe( true );
		await speaker.trigger( 'click' );
		expect( wrapper.vm.showUnavailable ).toBe( false );
		await speaker.trigger( 'click' );
		expect( wrapper.vm.showUnavailable ).toBe( true );
	} );

	test.each( [ false, true ] )( 'closing ignores a pending load (failure: %s)', async ( fails ) => {
		let finish;
		global.fetch = jest.fn( () => new Promise( ( resolve, reject ) => {
			finish = () => fails ? reject( new Error( 'Failed' ) ) : resolve( {
				ok: true,
				json: async () => ( { sections: [ { audio: { key: 'audio.mp3' } } ] } )
			} );
		} ) );
		await render();
		await wrapper.get( 'button' ).trigger( 'click' );
		await wrapper.get( 'button' ).trigger( 'click' );
		finish();
		await flushPromises();
		expect( wrapper.vm.isVisible ).toBe( false );
		expect( wrapper.vm.showUnavailable ).toBe( false );
		expect( wrapper.vm.audioSet ).toEqual( [] );
		expect( global.fetch ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'shows the title of the section being played', async () => {
		global.fetch = () => Promise.resolve( {
			ok: true,
			json: async () => ( { sections: [
				{ title: 'Lead', audio: { key: 'lead.mp3' } },
				{ title: 'Background', audio: { key: 'background.mp3' } }
			] } )
		} );
		await render();
		await wrapper.get( 'button' ).trigger( 'click' );
		await flushPromises();

		const title = () => document.querySelector(
			'.ext-readerExperiments-readAloud__playback-toolbar__header-title'
		).textContent.trim();

		const label = () => document.querySelector(
			'.ext-readerExperiments-readAloud__playback-toolbar__header-title'
		).getAttribute( 'aria-label' );

		expect( title() ).toBe( 'Lead' );
		expect( label() ).toBe( 'readerexperiments-readaloud-return-to-reading:[Lead]' );
		await wrapper.vm.audioPlayer.$emit( 'indexchange', 1 );
		expect( title() ).toBe( 'Background' );
		expect( label() ).toBe( 'readerexperiments-readaloud-return-to-reading:[Background]' );
	} );

	test( 'clicking the section title returns to the highlighted word', async () => {
		global.fetch = () => Promise.resolve( {
			ok: true,
			json: async () => ( { sections: [ { title: 'Lead', audio: { key: 'lead.mp3' } } ] } )
		} );
		await render();
		await wrapper.get( 'button' ).trigger( 'click' );
		await flushPromises();

		document.querySelector(
			'.ext-readerExperiments-readAloud__playback-toolbar__header-title'
		).click();

		expect( mockResume ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'shows a loading state while checking for audio', async () => {
		let finish;
		global.fetch = jest.fn( () => new Promise( ( resolve ) => {
			finish = () => resolve( {
				ok: true,
				json: async () => ( { sections: [ { audio: { key: 'audio.mp3' } } ] } )
			} );
		} ) );
		await render();
		const speaker = wrapper.get( 'button' );
		await speaker.trigger( 'click' );

		expect( speaker.find( '.cdx-progress-indicator' ).exists() ).toBe( true );
		expect( speaker.attributes( 'aria-busy' ) ).toBe( 'true' );
		expect( wrapper.vm.isVisible ).toBe( false );
		expect( wrapper.vm.showUnavailable ).toBe( false );

		finish();
		await flushPromises();
		expect( speaker.find( '.cdx-progress-indicator' ).exists() ).toBe( false );
		expect( speaker.attributes( 'aria-busy' ) ).toBe( 'false' );
		expect( wrapper.vm.isVisible ).toBe( true );
		expect( global.fetch ).toHaveBeenCalledWith( './files/readAloud/tts-v2/manifest.json' );
	} );

	test( 'does not request a manifest outside the corpus', async () => {
		global.fetch = jest.fn();
		await render();
		await wrapper.setProps( { manifestPath: null } );
		await wrapper.get( 'button' ).trigger( 'click' );
		expect( wrapper.vm.showUnavailable ).toBe( true );
		expect( wrapper.vm.isChecking ).toBe( false );
		expect( global.fetch ).not.toHaveBeenCalled();
	} );

	test( 'shows unavailable and stops requesting when the manifest does not exist', async () => {
		global.fetch = jest.fn( () => Promise.resolve( { ok: false, status: 404 } ) );
		await render();
		const speaker = wrapper.get( 'button' );
		await speaker.trigger( 'click' );
		await flushPromises();
		expect( wrapper.vm.isChecking ).toBe( false );
		expect( wrapper.vm.isVisible ).toBe( false );
		expect( wrapper.vm.showUnavailable ).toBe( true );
		expect( mw.hook ).not.toHaveBeenCalledWith( 'ext.readerExperiments.readAloud.start' );

		// Close the dialog, then open it again.
		await speaker.trigger( 'click' );
		await speaker.trigger( 'click' );
		await flushPromises();
		expect( wrapper.vm.showUnavailable ).toBe( true );
		expect( global.fetch ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'shows unavailable and tries again later when the request fails', async () => {
		global.fetch = jest.fn( () => Promise.reject( new TypeError( 'Failed to fetch' ) ) );
		await render();
		const speaker = wrapper.get( 'button' );
		await speaker.trigger( 'click' );
		await flushPromises();
		expect( wrapper.vm.isChecking ).toBe( false );
		expect( wrapper.vm.showUnavailable ).toBe( true );

		await speaker.trigger( 'click' );
		await speaker.trigger( 'click' );
		await flushPromises();
		expect( global.fetch ).toHaveBeenCalledTimes( 2 );
	} );

	test( 'disables seeking and shows a spinner while the audio is loading', async () => {
		await render();
		await wrapper.get( 'button' ).trigger( 'click' );
		await flushPromises();

		const seekButtons = () => [
			...document.querySelectorAll( '[aria-label^="readerexperiments-readaloud-seek"]' )
		];
		const spinner = () => document.querySelector( '.cdx-progress-indicator' );

		expect( seekButtons() ).toHaveLength( 2 );
		expect( seekButtons().every( ( button ) => button.disabled ) ).toBe( true );
		expect( spinner() ).not.toBeNull();

		await wrapper.vm.audioPlayer.$emit( 'canplay' );
		expect( seekButtons().every( ( button ) => !button.disabled ) ).toBe( true );
		expect( spinner() ).toBeNull();

		await wrapper.vm.audioPlayer.$emit( 'waiting' );
		expect( seekButtons().every( ( button ) => button.disabled ) ).toBe( true );
		expect( spinner() ).not.toBeNull();

		await wrapper.vm.audioPlayer.$emit( 'playing' );
		expect( spinner() ).toBeNull();
	} );

	test( 'play button surfaces error when audio cannot start', async () => {
		jest.spyOn( window.HTMLMediaElement.prototype, 'play' ).mockRejectedValue(
			Object.assign( new Error( 'unsupported' ), { name: 'NotSupportedError' } )
		);
		await render();
		await wrapper.get( 'button' ).trigger( 'click' );
		await flushPromises();

		await wrapper.vm.audioPlayer.$emit( 'canplay' );

		teleportTarget.querySelector( '[aria-label="readerexperiments-readaloud-play"]' ).click();
		await flushPromises();

		expect( wrapper.vm.hasError ).toBe( true );
		expect( teleportTarget.querySelector( '.cdx-message--error' ) ).not.toBeNull();
	} );

	test( 'shows the error and stops the spinner when audio fails', async () => {
		await render();
		await wrapper.get( 'button' ).trigger( 'click' );
		await flushPromises();
		expect( teleportTarget.querySelector( '.cdx-progress-indicator' ) ).not.toBeNull();

		await wrapper.vm.audioPlayer.$emit( 'error', { code: 4 } );

		expect( teleportTarget.querySelector( '.cdx-message--error' ).textContent )
			.toContain( 'readerexperiments-readaloud-playback-error-message' );
		expect( teleportTarget.querySelector( '.cdx-progress-indicator' ) ).toBeNull();
		expect( wrapper.vm.isPlaying ).toBe( false );

		const seekButtons = [
			...teleportTarget.querySelectorAll( '[aria-label^="readerexperiments-readaloud-seek"]' )
		];
		expect( seekButtons.every( ( button ) => !button.disabled ) ).toBe( true );
		expect( mw.log.warn ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'dismissing the error allows a later error to show again', async () => {
		await render();
		await wrapper.get( 'button' ).trigger( 'click' );
		await flushPromises();
		await wrapper.vm.audioPlayer.$emit( 'error', { code: 4 } );
		expect( wrapper.findComponent( CdxMessage ).exists() ).toBe( true );

		teleportTarget.querySelector( '.cdx-message__dismiss-button' ).click();
		await nextTick();
		expect( wrapper.vm.hasError ).toBe( false );
		expect( wrapper.findComponent( CdxMessage ).exists() ).toBe( false );
		expect( wrapper.vm.isVisible ).toBe( true );
		expect(
			teleportTarget.querySelector( '[aria-label="readerexperiments-readaloud-play"]' )
		).not.toBeNull();

		await wrapper.vm.audioPlayer.$emit( 'error', { code: 4 } );
		expect( wrapper.findComponent( CdxMessage ).exists() ).toBe( true );
	} );

	test( 'closing the player clears the error', async () => {
		await render();
		const speaker = wrapper.get( 'button' );
		await speaker.trigger( 'click' );
		await flushPromises();
		await wrapper.vm.audioPlayer.$emit( 'error', { code: 4 } );
		expect( wrapper.findComponent( CdxMessage ).exists() ).toBe( true );

		teleportTarget.querySelector( '[aria-label="readerexperiments-readaloud-close"]' ).click();
		await nextTick();
		expect( wrapper.vm.hasError ).toBe( false );

		await speaker.trigger( 'click' );
		await flushPromises();
		expect( wrapper.findComponent( CdxMessage ).exists() ).toBe( false );
	} );
} );

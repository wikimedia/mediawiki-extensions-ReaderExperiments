const { mount, flushPromises } = require( '@vue/test-utils' );

const AudioSet = require( '../../resources/experiments/readAloud/components/AudioSet.vue' );

describe( 'AudioSet', () => {
	let wrapper;
	let audios;

	beforeEach( () => {
		audios = [];

		jest.spyOn( window, 'Audio' ).mockImplementation( () => {
			const audio = document.createElement( 'audio' );
			audios.push( audio );
			return audio;
		} );
		jest.spyOn( window.HTMLMediaElement.prototype, 'play' ).mockResolvedValue( undefined );
		jest.spyOn( window.HTMLMediaElement.prototype, 'pause' ).mockImplementation( () => {} );
	} );

	afterEach( () => {
		if ( wrapper ) {
			wrapper.unmount();
			wrapper = undefined;
		}
		jest.restoreAllMocks();
	} );

	function render() {
		wrapper = mount( AudioSet, {
			props: { src: [ 'a.mp3', 'b.mp3' ] }
		} );
	}

	function mockPlayRejection( name ) {
		window.HTMLMediaElement.prototype.play.mockRejectedValue(
			Object.assign( new Error( name ), { name } )
		);
	}

	test( 'emits indexchange when playback moves to another file', () => {
		render();

		audios[ 0 ].dispatchEvent( new Event( 'ended' ) );
		audios[ 1 ].dispatchEvent( new Event( 'ended' ) );

		expect( wrapper.emitted( 'indexchange' ) ).toEqual( [ [ 1 ], [ 0 ] ] );
	} );

	test( 'reports a rejected play()', async () => {
		mockPlayRejection( 'NotSupportedError' );
		render();

		await wrapper.vm.play();

		expect( wrapper.emitted( 'error' ) ).toHaveLength( 1 );
	} );

	test( 'reports a failing section only once it is the active one', () => {
		render();

		audios[ 1 ].dispatchEvent( new Event( 'error' ) );
		expect( wrapper.emitted( 'error' ) ).toBeUndefined();

		audios[ 0 ].dispatchEvent( new Event( 'error' ) );
		expect( wrapper.emitted( 'error' ) ).toHaveLength( 1 );
	} );

	test( 'reports a failed section when playback reaches it', async () => {
		render();

		audios[ 1 ].dispatchEvent( new Event( 'error' ) );
		mockPlayRejection( 'NotSupportedError' );

		audios[ 0 ].dispatchEvent( new Event( 'ended' ) );
		await flushPromises();

		expect( wrapper.emitted( 'error' ) ).toHaveLength( 1 );
	} );
} );

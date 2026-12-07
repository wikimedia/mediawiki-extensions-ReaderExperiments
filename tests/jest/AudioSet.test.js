const { mount } = require( '@vue/test-utils' );

const AudioSet = require( '../../resources/experiments/readAloud/components/AudioSet.vue' );

describe( 'AudioSet', () => {
	afterEach( () => jest.restoreAllMocks() );

	test( 'emits sectionchange when playback moves to another file', () => {
		const audios = [];
		jest.spyOn( window, 'Audio' ).mockImplementation( () => {
			const audio = document.createElement( 'audio' );
			audio.play = jest.fn( () => Promise.resolve() );
			audio.pause = jest.fn();
			audios.push( audio );
			return audio;
		} );
		const wrapper = mount( AudioSet, { props: { src: [ 'a.mp3', 'b.mp3' ] } } );

		audios[ 0 ].dispatchEvent( new Event( 'ended' ) );
		audios[ 1 ].dispatchEvent( new Event( 'ended' ) );

		expect( wrapper.emitted( 'sectionchange' ) ).toEqual( [ [ 1 ], [ 0 ] ] );
		wrapper.unmount();
	} );
} );

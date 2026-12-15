const { followReading } = require( '../../resources/experiments/readAloud/followReading.js' );

describe( 'ReadAloud viewport following', () => {
	let follower;
	let range;
	let root;
	let top;
	beforeEach( () => {
		top = 600;
		jest.replaceProperty( window, 'innerHeight', 800 );
		jest.replaceProperty( window, 'scrollY', 0 );
		jest.spyOn( window, 'scrollTo' ).mockImplementation( ( options ) => {
			window.scrollY = options.top;
		} );
		Range.prototype.getBoundingClientRect = jest.fn( () => ( { top, bottom: top + 20, height: 20 } ) );
		root = document.createElement( 'div' );
		root.innerHTML = '<p style="line-height: 20px">Apollo eight flew</p>';
		range = document.createRange();
		range.selectNodeContents( root.firstChild );
		follower = followReading();
	} );
	afterEach( () => {
		follower.destroy();
		delete Range.prototype.getBoundingClientRect;
		jest.restoreAllMocks();
	} );

	function update() {
		follower.update( range );
	}

	test( 'centers initially, waits until three lines remain, then centers that line', () => {
		update();
		expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 210, behavior: 'smooth' } );
		window.dispatchEvent( new Event( 'scroll' ) );
		top = 720;
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
		top = 740;
		update();
		expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 560, behavior: 'smooth' } );
	} );

	test( 'scrolls on the third line above the toolbar, before the last visible line', () => {
		const toolbar = document.createElement( 'div' );
		toolbar.className = 'ext-readerExperiments-readAloud__playback-toolbar';
		document.body.appendChild( toolbar );
		jest.spyOn( toolbar, 'getBoundingClientRect' ).mockReturnValue( {
			top: 700, bottom: 800, height: 100
		} );
		try {
			update();
			expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 260, behavior: 'smooth' } );
			top = 620;
			update();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
			// This line ends at 660; two more 20px lines fit above the toolbar.
			top = 640;
			update();
			expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 560, behavior: 'smooth' } );
		} finally {
			toolbar.remove();
		}
	} );

	test( 'uses paragraph spacing for a word inside an inline element', () => {
		root.innerHTML = '<p style="line-height: 40px"><b style="display: inline; line-height: normal">Apollo eight flew</b></p>';
		range.selectNodeContents( root.querySelector( 'b' ) );
		update();
		top = 660;
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
		top = 700;
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 2 );
		expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 520, behavior: 'smooth' } );
	} );

	describe( 'while a smooth scroll is in progress', () => {
		beforeEach( () => {
			jest.useFakeTimers();
			window.scrollTo.mockImplementation( () => {} );
		} );
		afterEach( () => {
			jest.useRealTimers();
		} );

		test( 'ignores intermediate positions and does not restart the animation', () => {
			update();
			for ( const position of [ 50, 100, 150 ] ) {
				window.scrollY = position;
				window.dispatchEvent( new Event( 'scroll' ) );
				top = 780;
				update();
			}
			expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
			window.scrollY = 210;
			window.dispatchEvent( new Event( 'scrollend' ) );
			update();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 2 );
		} );

		test( 'continues after scroll events settle without scrollend', () => {
			update();
			window.scrollY = 180;
			window.dispatchEvent( new Event( 'scroll' ) );
			jest.advanceTimersByTime( 150 );
			top = 780;
			update();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 2 );
		} );

		test.each( [ 'wheel', 'touchmove', 'keydown' ] )( '%s interrupts following', ( type ) => {
			update();
			window.dispatchEvent( type === 'keydown' ?
				new KeyboardEvent( type, { key: 'PageDown' } ) : new Event( type ) );
			window.scrollY = 100;
			window.dispatchEvent( new Event( 'scroll' ) );
			window.dispatchEvent( new Event( 'scrollend' ) );
			top = 780;
			update();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
			follower.resume();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 2 );
		} );
	} );

	test( 'manual scrolling disables following for the session', () => {
		update();
		window.scrollY = 500;
		window.dispatchEvent( new Event( 'scroll' ) );
		top = 780;
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'manual scrolling before captions arrive disables initial centering', () => {
		window.scrollY = 500;
		window.dispatchEvent( new Event( 'scroll' ) );
		update();
		expect( window.scrollTo ).not.toHaveBeenCalled();
	} );

	test( 'ignores missing or hidden ranges and centers when visible', () => {
		follower.update( null );
		Range.prototype.getBoundingClientRect.mockReturnValueOnce( { height: 0 } );
		update();
		expect( window.scrollTo ).not.toHaveBeenCalled();
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'does not scroll above the start of the page', () => {
		top = 100;
		update();
		expect( window.scrollTo ).toHaveBeenCalledWith( { top: 0, behavior: 'smooth' } );
	} );

	test( 'stops following on disposal and resets for a new session', () => {
		follower.destroy();
		update();
		expect( window.scrollTo ).not.toHaveBeenCalled();
		follower = followReading();
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
	} );

	describe( 'when the reader requests to resume following', () => {
		test( 'resuming returns to the highlighted word and follows again', () => {
			update();
			window.scrollY = 500;
			window.dispatchEvent( new Event( 'scroll' ) );
			top = 100;
			follower.resume();
			expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 210, behavior: 'smooth' } );
			top = 780;
			update();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 3 );
		} );

		test( 'resuming does nothing while already following', () => {
			update();
			follower.resume();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
		} );

		test( 'resuming between words centers the next word', () => {
			update();
			follower.update( null );
			window.scrollY = 500;
			window.dispatchEvent( new Event( 'scroll' ) );
			follower.resume();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
			update();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 2 );
		} );

		test( 'does not resume after disposal', () => {
			update();
			window.scrollY = 500;
			window.dispatchEvent( new Event( 'scroll' ) );
			follower.destroy();
			follower.resume();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
		} );

		describe( 'when the reader collapsed the section being read', () => {
			let content;
			beforeEach( () => {
				root.innerHTML = '<div class="mf-collapsible-heading"><h2>Background</h2>' +
					'<button class="mf-collapsible-toggle"></button></div>' +
					'<div class="mf-collapsible-content"><p style="line-height: 20px">Apollo eight flew</p></div>';
				content = root.querySelector( '.mf-collapsible-content' );
				// Expand the section on click
				root.querySelector( '.mf-collapsible-heading' ).addEventListener( 'click', () => {
					content.removeAttribute( 'hidden' );
				} );
				range.selectNodeContents( content.firstChild );
				// A word in a collapsed section takes up no space.
				Range.prototype.getBoundingClientRect.mockImplementation( () => (
					content.hasAttribute( 'hidden' ) ?
						{ top: 0, bottom: 0, height: 0 } :
						{ top, bottom: top + 20, height: 20 }
				) );
			} );

			test( 'resuming after scrolling away expands the section and centers the word', () => {
				update();
				window.scrollY = 500;
				window.dispatchEvent( new Event( 'scroll' ) );
				content.setAttribute( 'hidden', '' );
				follower.resume();
				expect( content.hasAttribute( 'hidden' ) ).toBe( false );
				expect( window.scrollTo ).toHaveBeenCalledTimes( 2 );
			} );

			test( 'resuming expands the section even while autoscroll is active', () => {
				update();
				content.setAttribute( 'hidden', '' );
				follower.resume();
				expect( content.hasAttribute( 'hidden' ) ).toBe( false );
				expect( window.scrollTo ).toHaveBeenCalledTimes( 2 );
			} );
		} );
	} );
} );

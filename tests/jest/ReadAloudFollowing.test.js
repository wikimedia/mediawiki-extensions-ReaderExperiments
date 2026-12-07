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
		expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 210, behavior: 'instant' } );
		window.dispatchEvent( new Event( 'scroll' ) );
		top = 720;
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
		top = 740;
		update();
		expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 560, behavior: 'instant' } );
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
			expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 260, behavior: 'instant' } );
			top = 620;
			update();
			expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
			// This line ends at 660; two more 20px lines fit above the toolbar.
			top = 640;
			update();
			expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 560, behavior: 'instant' } );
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
		expect( window.scrollTo ).toHaveBeenLastCalledWith( { top: 520, behavior: 'instant' } );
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
		expect( window.scrollTo ).toHaveBeenCalledWith( { top: 0, behavior: 'instant' } );
	} );

	test( 'stops following on disposal and resets for a new session', () => {
		follower.destroy();
		update();
		expect( window.scrollTo ).not.toHaveBeenCalled();
		follower = followReading();
		update();
		expect( window.scrollTo ).toHaveBeenCalledTimes( 1 );
	} );
} );

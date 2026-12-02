const Vue = require( 'vue' );

jest.mock( '../../resources/experiments/readAloud/App.vue', () => ( {} ) );

describe( 'Read aloud toolbar integration', () => {
	beforeEach( () => {
		Vue.createMwApp = jest.fn( () => ( { mount: jest.fn() } ) );
		mw.config.get.mockImplementation( ( key ) => key === 'wgReaderExperimentsReadAloud' ? {
			ttsBaseUri: 'https://example.org/audio/',
			audioArticlesUrl: 'https://example.org/audio-articles',
			manifestPath: null
		} : undefined );
	} );

	afterEach( () => {
		document.body.innerHTML = '';
		delete Vue.createMwApp;
		mw.config.get.mockReset();
	} );

	function init() {
		jest.isolateModules( () => {
			jest.doMock( 'vue', () => Vue );
			require( '../../resources/experiments/readAloud/init.js' );
		} );
	}

	test( 'inserts before watch and mounts only once', () => {
		document.body.innerHTML = '<ul class="page-actions-menu__list">' +
			'<li id="page-actions-watch"></li></ul>';
		init();
		init();
		expect( document.querySelector( 'ul' ).firstElementChild.id )
			.toBe( 'ext-readerExperiments-readAloud' );
		expect( Vue.createMwApp ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'inserts before bookmark when watch is absent', () => {
		document.body.innerHTML = '<ul class="page-actions-menu__list">' +
			'<li id="page-actions-bookmark"></li></ul>';
		init();
		expect( document.querySelector( 'ul' ).firstElementChild.id )
			.toBe( 'ext-readerExperiments-readAloud' );
		expect( Vue.createMwApp ).toHaveBeenCalledTimes( 1 );
	} );

	test( 'does not mount without the Minerva toolbar', () => {
		init();
		expect( Vue.createMwApp ).not.toHaveBeenCalled();
	} );

	test( 'appends read aloud action to end of toolbar when neither subscribe action is present', () => {
		document.body.innerHTML = '<ul class="page-actions-menu__list">' +
			'<li id="page-actions-edit"></li></ul>';
		init();
		expect( document.querySelector( 'ul' ).lastElementChild.id )
			.toBe( 'ext-readerExperiments-readAloud' );
		expect( Vue.createMwApp ).toHaveBeenCalledTimes( 1 );
	} );
} );

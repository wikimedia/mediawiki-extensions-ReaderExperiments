const EXPOSED_KEY = 'mw.readerExperiments.readAloud.exposed';
const PLAYER_MODULE = 'ext.readerExperiments/readAloud';

describe( 'Read aloud instrumentation', () => {
	let storedValues;
	let experiment;

	beforeEach( () => {
		storedValues = {};
		mw.storage = {
			get: jest.fn( ( key ) => key in storedValues ? storedValues[ key ] : null ),
			set: jest.fn( ( key, value ) => {
				storedValues[ key ] = value;
				return true;
			} )
		};
		mw.loader = { load: jest.fn() };
		experiment = {
			sendExposure: jest.fn(),
			isAssignedGroup: jest.fn( () => false )
		};
		mw.testKitchen = { getExperiment: jest.fn( () => Promise.resolve( experiment ) ) };
	} );

	afterEach( () => {
		delete mw.storage;
		delete mw.loader;
		delete mw.testKitchen;
		mw.config.get.mockReset();
	} );

	async function runInstrumentation( { isInAudioIndex, isTreatment } ) {
		mw.config.get.mockImplementation(
			( key ) => key === 'wgReaderExperimentsReadAloudIsInAudioIndex' ? isInAudioIndex : undefined
		);
		experiment.isAssignedGroup.mockImplementation(
			( ...groups ) => isTreatment && groups.includes( 'treatment' )
		);
		jest.isolateModules( () => {
			require( '../../resources/experiments/readAloud/instrumentation.js' );
		} );
		// Let the experiment promise resolve.
		await Promise.resolve();
	}

	test( 'treatment on an indexed article: exposes, remembers, and loads the player', async () => {
		await runInstrumentation( { isInAudioIndex: true, isTreatment: true } );
		expect( mw.testKitchen.getExperiment ).toHaveBeenCalledWith( 'read-aloud' );
		expect( experiment.sendExposure ).toHaveBeenCalledTimes( 1 );
		expect( mw.storage.set ).toHaveBeenCalledWith( EXPOSED_KEY, '1' );
		expect( mw.loader.load ).toHaveBeenCalledWith( PLAYER_MODULE );
	} );

	test( 'control on an indexed article: exposes but does not load the player', async () => {
		await runInstrumentation( { isInAudioIndex: true, isTreatment: false } );
		expect( experiment.sendExposure ).toHaveBeenCalledTimes( 1 );
		expect( mw.loader.load ).not.toHaveBeenCalled();
	} );

	test( 'treatment before exposure: does nothing on an article outside the index', async () => {
		await runInstrumentation( { isInAudioIndex: false, isTreatment: true } );
		expect( experiment.sendExposure ).not.toHaveBeenCalled();
		expect( mw.storage.set ).not.toHaveBeenCalled();
		expect( mw.loader.load ).not.toHaveBeenCalled();
	} );

	test( 'treatment after exposure: loads the player without new exposure', async () => {
		await runInstrumentation( { isInAudioIndex: true, isTreatment: true } );
		experiment.sendExposure.mockClear();
		mw.loader.load.mockClear();
		await runInstrumentation( { isInAudioIndex: false, isTreatment: true } );
		expect( experiment.sendExposure ).not.toHaveBeenCalled();
		expect( mw.loader.load ).toHaveBeenCalledWith( PLAYER_MODULE );
	} );

	test( 'logs a warning when the experiment is not available', async () => {
		const error = new Error( 'Test Kitchen error' );
		mw.testKitchen.getExperiment.mockReturnValue( Promise.reject( error ) );
		await runInstrumentation( { isInAudioIndex: true, isTreatment: true } );
		await Promise.resolve();
		expect( mw.log.warn ).toHaveBeenCalledWith( '[Read Aloud] Could not trigger exposure or load the player.', error );
		expect( mw.loader.load ).not.toHaveBeenCalled();
	} );

	test( 'treatment with unavailable storage: does not load the player outside the index', async () => {
		mw.storage.get.mockReturnValue( false );
		await runInstrumentation( { isInAudioIndex: false, isTreatment: true } );
		expect( mw.loader.load ).not.toHaveBeenCalled();
	} );
} );

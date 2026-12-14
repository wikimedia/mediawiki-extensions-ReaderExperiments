// Trigger exposure and load the player for the treatment group.
// (T447768) Hooks.php adds this module for both groups on articles in the audio index,
// and for the treatment group on all articles.
const { experimentName, groupTreatment } = require( './readAloudConfig.json' );

const EXPOSED_KEY = 'mw.readerExperiments.readAloud.exposed';
const PLAYER_MODULE = 'ext.readerExperiments/readAloud';

const isInAudioIndex = mw.config.get( 'wgReaderExperimentsReadAloudIsInAudioIndex' ) === true;

mw.testKitchen.getExperiment( experimentName ).then( ( experiment ) => {
	if ( isInAudioIndex ) {
		experiment.sendExposure();
		// Remember the exposure, so that treatment sees the player on all later articles.
		// NOTE If storage fails, the player will show on corpus articles only.
		mw.storage.set( EXPOSED_KEY, '1' );
	}

	if (
		experiment.isAssignedGroup( groupTreatment ) &&
		( isInAudioIndex || mw.storage.get( EXPOSED_KEY ) === '1' )
	) {
		mw.loader.load( PLAYER_MODULE );
	}
} ).catch( ( error ) => {
	mw.log.warn( '[Read Aloud] Could not trigger exposure or load the player.', error );
} );

// TODO T434900 implement instrumentation

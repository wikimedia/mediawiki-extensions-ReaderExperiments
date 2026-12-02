const Vue = require( 'vue' );
const App = require( './App.vue' );

const toolbar = document.querySelector( '.page-actions-menu__list' );
if ( toolbar && !document.getElementById( 'ext-readerExperiments-readAloud' ) ) {
	const articleId = mw.config.get( 'wgArticleId' );
	const revisionId = mw.config.get( 'wgRevisionId' );

	const container = document.createElement( 'li' );
	container.id = 'ext-readerExperiments-readAloud';
	// Use Minerva's existing toolbar item layout in both standard and minimal mode.
	container.className = 'page-actions-menu__list-item';
	const watch = toolbar.querySelector( '#page-actions-watch' );
	toolbar.insertBefore( container, watch );
	Vue.createMwApp(
		App,
		{
			ttsBaseUri: 'https://analytics.wikimedia.org/published/datasets/ml/tts/experiment-v2/',
			manifestPath: `enwiki/${ articleId }/${ revisionId }/manifest.json`
		}
	).mount( container );
}

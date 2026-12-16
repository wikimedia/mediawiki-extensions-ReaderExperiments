<template>
	<cdx-toggle-button
		ref="speaker"
		class="ext-readerExperiments-readAloud-action"
		:model-value="isVisible"
		quiet
		size="large"
		:aria-label="$i18n( 'readerexperiments-readaloud-title' ).text()"
		:aria-busy="isChecking"
		@update:model-value="toggle"
	>
		<cdx-progress-indicator v-if="isChecking">
			{{ $i18n( 'readerexperiments-readaloud-loading' ).text() }}
		</cdx-progress-indicator>
		<cdx-icon v-else :icon="cdxIconVolumeUp"></cdx-icon>
	</cdx-toggle-button>
	<cdx-popover
		:anchor="speaker"
		:open="showCoachMark"
		class="ext-readerExperiments-readAloud-coachMark ext-readerExperiments-readAloud-introduction"
		role="region"
		aria-labelledby="read-aloud-coach-title"
		:title="$i18n( 'readerexperiments-readaloud-title' ).text()"
		:use-close-button="true"
		:close-button-label="$i18n( 'readerexperiments-readaloud-dismiss' ).text()"
		:primary-action="{
			label: $i18n( 'readerexperiments-readaloud-try' ).text(),
			actionType: 'progressive'
		}"
		placement="bottom-end"
		@update:open="dismiss"
		@primary="start"
	>
		<template #header>
			<div class="ext-readerExperiments-readAloud-sky" aria-hidden="true"></div>
			<div class="ext-readerExperiments-readAloud-heading">
				<h2 id="read-aloud-coach-title">
					{{ $i18n( 'readerexperiments-readaloud-title' ).text() }}
				</h2>
				<cdx-button
					weight="quiet"
					:aria-label="$i18n( 'readerexperiments-readaloud-dismiss' ).text()"
					@click="dismissAndFocus"
				>
					<cdx-icon :icon="cdxIconClose"></cdx-icon>
				</cdx-button>
			</div>
		</template>
		<p>{{ $i18n( 'readerexperiments-readaloud-description' ).text() }}</p>
	</cdx-popover>
	<!-- Shown when audio is missing, outdated, or fails to load.
		The button stays disabled until the audio articles page URL is configured. -->
	<cdx-popover
		:anchor="speaker"
		:open="showUnavailable"
		class="ext-readerExperiments-readAloud-coachMark ext-readerExperiments-readAloud-unavailable"
		:title="$i18n( 'readerexperiments-readaloud-unavailable-title' ).text()"
		:use-close-button="true"
		:close-button-label="$i18n( 'readerexperiments-readaloud-close' ).text()"
		placement="bottom-end"
		@update:open="showUnavailable = $event"
	>
		<p>{{ $i18n( 'readerexperiments-readaloud-unavailable-description' ).text() }}</p>
		<template #footer>
			<cdx-button
				action="progressive"
				weight="primary"
				:disabled="!audioArticlesUrl"
				@click="viewAudioArticles"
			>
				{{ $i18n( 'readerexperiments-readaloud-view-articles' ).text() }}
			</cdx-button>
		</template>
	</cdx-popover>
	<audio-set
		v-if="audioSet.length > 0"
		ref="audioPlayer"
		autoplay
		preload="auto"
		:src="audioSet"
		:playback-rate="playbackRate"
		@durationchange="onDurationChange"
		@timeupdate="onTimeUpdate"
		@play="onPlay"
		@pause="onPause"
		@ended="onEnded"
		@progress="onProgress"
		@canplay="onCanPlay"
		@loadstart="onLoadStart"
		@waiting="onWaiting"
		@playing="onPlaying"
		@indexchange="onIndexChange"
		@error="onError"
	></audio-set>
	<teleport :to="teleportTarget">
		<playback-toolbar
			v-show="isVisible"
			:is-playing="isPlaying"
			:is-loading="isLoading"
			:current-time="currentTime"
			:duration="duration"
			:section-title="sectionTitle"
			:seek-offset="seekOffsetSeconds"
			:has-error="hasError"
			@dismiss-error="hasError = false"
			@play="play"
			@pause="pause"
			@backward="seekTo( -seekOffsetSeconds )"
			@forward="seekTo( seekOffsetSeconds )"
			@close="onClose"
			@return-to-highlight="onReturnToHighlight"
			@speed="( rate ) => setPlaybackRate( rate )"
		>
		</playback-toolbar>
	</teleport>
</template>

<script>
const {
	computed,
	defineComponent,
	ref,
	watch,
	onMounted,
	onBeforeUnmount,
	inject
} = require( 'vue' );
const {
	CdxButton,
	CdxToggleButton,
	CdxIcon,
	CdxPopover,
	CdxProgressIndicator
} = require( '@wikimedia/codex' );
const { cdxIconVolumeUp, cdxIconClose } = require( './readAloudIcons.json' );
const SEEN_KEY = 'mw.readerExperiments.readAloud.coachMarkSeen';
const SEEK_OFFSET_SECONDS = 30;
const AudioSet = require( './components/AudioSet.vue' );
const PlaybackToolbar = require( './components/PlaybackToolbar.vue' );
const { createWordHighlighter } = require( './wordHighlighter.js' );
const { followReading } = require( './followReading.js' );

// @vue/component
module.exports = exports = defineComponent( {
	name: 'ReadAloud',
	components: {
		CdxButton,
		CdxToggleButton,
		CdxIcon,
		CdxPopover,
		CdxProgressIndicator,
		AudioSet,
		PlaybackToolbar
	},
	props: {
		ttsBaseUri: {
			type: String,
			required: true
		},
		manifestPath: {
			type: String,
			default: null
		},
		audioArticlesUrl: {
			type: String,
			required: true
		}
	},
	setup( props ) {
		const speaker = ref( null );
		const showUnavailable = ref( false );
		const audioPlayer = ref( null );
		const playbackRate = ref( 1 );
		const currentTime = ref( 0 );
		const isPlaying = ref( false );
		const isLoading = ref( true );
		const duration = ref( 0 );
		const buffered = ref( 0 );
		const isVisible = ref( false );
		// True while requesting the manifest, before the player opens. Shows a
		// loading state while checking whether audio exists for this revision.
		const isChecking = ref( false );
		const manifest = ref( null );
		const hasError = ref( false );
		let loadId = 0;
		// Set when the server reports that the manifest does not exist, so later
		// clicks on this page show "unavailable" without requesting it again.
		let isManifestMissing = false;
		const audioSet = computed( () => ( manifest.value && manifest.value.sections || [] ).map( ( section ) => props.ttsBaseUri + section.audio.key ) );
		const activeSectionIndex = ref( 0 );
		const sectionTitle = computed( () => {
			const section = manifest.value && manifest.value.sections &&
				manifest.value.sections[ activeSectionIndex.value ];
			return section && section.title || '';
		} );
		const teleportTarget = inject( 'CdxTeleportTarget' );
		let wordHighlighter = null;
		let follower = null;

		function destroyWordHighlighter() {
			if ( follower ) {
				follower.destroy();
				follower = null;
			}
			if ( wordHighlighter ) {
				wordHighlighter.destroy();
				wordHighlighter = null;
			}
		}

		/**
		 * Highlight the spoken words of the article.
		 *
		 * @param {Object[]} sections Sections of the TTS manifest.
		 */
		function createHighlighterForSections( sections ) {
			destroyWordHighlighter();
			follower = followReading();
			wordHighlighter = createWordHighlighter( {
				ttsBaseUri: props.ttsBaseUri,
				sections,
				contentRoot: document.querySelector( '#mw-content-text .mw-parser-output' ),
				getPosition: () => audioPlayer.value && audioPlayer.value.getSectionPosition(),
				onRangeChange: ( range ) => follower && follower.update( range )
			} );
		}

		// Update the highlight on every frame only while the audio plays.
		watch( isPlaying, ( playing ) => {
			if ( !wordHighlighter ) {
				return;
			}
			if ( playing ) {
				wordHighlighter.start();
			} else {
				wordHighlighter.stop();
				wordHighlighter.update();
			}
		} );

		function onError( error ) {
			mw.log.warn( 'Read Aloud: audio playback failed', error );
			hasError.value = true;
			isLoading.value = false;
			isPlaying.value = false;
		}

		function onDurationChange() {
			duration.value = audioPlayer.value && audioPlayer.value.duration || 0;
		}

		function onTimeUpdate() {
			currentTime.value = audioPlayer.value && audioPlayer.value.currentTime || 0;
			// Also update the highlight when the reader seeks while the audio is paused.
			if ( wordHighlighter ) {
				wordHighlighter.update();
			}
		}

		function onPlay() {
			isPlaying.value = true;
		}

		function onPause() {
			isPlaying.value = false;
		}

		function onEnded() {
			isPlaying.value = false;
		}

		function onProgress() {
			if ( audioPlayer.value && audioPlayer.value.buffered.length ) {
				buffered.value = audioPlayer.value.buffered.end( 0 );
			}
		}

		function onCanPlay() {
			isLoading.value = false;
		}

		// Browser started to load a resource.
		// https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/loadstart_event
		function onLoadStart() {
			isLoading.value = true;
		}

		// Playback stopped because the next media data isn't available yet (buffering).
		// https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/waiting_event
		function onWaiting() {
			isLoading.value = true;
		}

		// Playback started or restarted.
		// https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playing_event
		function onPlaying() {
			isLoading.value = false;
		}

		function onIndexChange( index ) {
			activeSectionIndex.value = index;
		}

		function onReturnToHighlight() {
			if ( follower ) {
				follower.resume();
			}
		}

		function play() {
			if ( !audioPlayer.value ) {
				return;
			}

			audioPlayer.value.play();
		}

		function pause() {
			if ( !audioPlayer.value ) {
				return;
			}

			audioPlayer.value.pause();
		}

		/**
		 * Stop the audio (implicit through clearing manifest),
		 * and then dismiss the toolbar.
		 */
		function onClose() {
			loadId++;
			destroyWordHighlighter();
			hasError.value = false;
			manifest.value = null;
			currentTime.value = 0;
			isVisible.value = false;
			isChecking.value = false;
		}

		/**
		 * Seek forward or backward by offset amount (seconds)
		 * Limited to start or end of track by the browser
		 *
		 * @param {number} timeOffset Seconds to move within track.
		 */
		function seekTo( timeOffset ) {
			if ( !audioPlayer.value ) {
				return;
			}

			audioPlayer.value.currentTime += timeOffset;
		}

		/**
		 * Set the audio's playback rate.
		 *
		 * @param {number} rate
		 */
		function setPlaybackRate( rate ) {
			if ( !audioPlayer.value ) {
				return;
			}

			playbackRate.value = rate;
		}

		/**
		 * Request the manifest. This checks that audio exists for the
		 * displayed revision (T447688).
		 *
		 * @param {string} manifestPath
		 * @return {Promise<Object>} Rejects when the audio is unavailable.
		 */
		async function fetchManifest( manifestPath ) {
			const response = await fetch( props.ttsBaseUri + manifestPath );
			if ( response.status === 404 ) {
				isManifestMissing = true;
			}
			if ( !response.ok ) {
				throw new Error( 'Unable to load audio manifest' );
			}
			return response.json();
		}

		/**
		 * Load the audio source.
		 *
		 * @param {Object} data The manifest
		 */
		function load( data ) {
			currentTime.value = 0;
			duration.value = 0;
			buffered.value = 0;
			isPlaying.value = false;
			isLoading.value = true;
			activeSectionIndex.value = 0;
			hasError.value = false;
			manifest.value = data;
			createHighlighterForSections( data.sections || [] );
		}

		const showCoachMark = ref( false );
		let openingFrame;
		onMounted( () => {
			if ( !props.manifestPath || mw.storage.get( SEEN_KEY ) ) {
				return;
			}
			// ResourceLoader applies module styles on an animation frame. Wait for
			// that paint before Codex measures the newly inserted toolbar button.
			openingFrame = requestAnimationFrame( () => {
				openingFrame = requestAnimationFrame( () => {
					showCoachMark.value = true;
					mw.storage.set( SEEN_KEY, '1' );
				} );
			} );
		} );
		onBeforeUnmount( () => {
			// Bump the ID so pending manifest responses no longer match and are ignored.
			loadId++;
			cancelAnimationFrame( openingFrame );
			destroyWordHighlighter();
		} );

		function dismiss() {
			cancelAnimationFrame( openingFrame );
			showCoachMark.value = false;
		}

		function dismissAndFocus() {
			dismiss();
			// Vue exposes a native button element, not a jQuery object.
			// eslint-disable-next-line no-jquery/no-event-shorthand
			speaker.value.$el.focus();
		}

		function viewAudioArticles() {
			if ( props.audioArticlesUrl ) {
				window.location.assign( props.audioArticlesUrl );
			}
		}

		async function start() {
			dismissAndFocus();
			if ( isVisible.value || isChecking.value || showUnavailable.value ) {
				onClose();
				showUnavailable.value = false;
				return;
			}
			if ( !props.manifestPath || isManifestMissing ) {
				showUnavailable.value = true;
				return;
			}
			showUnavailable.value = false;
			mw.storage.set( SEEN_KEY, '1' );
			const requestId = ++loadId;
			isChecking.value = true;

			let data;
			try {
				data = await fetchManifest( props.manifestPath );
			} catch ( e ) {
				if ( requestId !== loadId ) {
					return;
				}
				isChecking.value = false;
				showUnavailable.value = true;
				return;
			}
			if ( requestId !== loadId ) {
				return;
			}
			isChecking.value = false;
			// Playback (T434890) can subscribe to either entry point here.
			mw.hook( 'ext.readerExperiments.readAloud.start' ).fire();
			isVisible.value = true;
			load( data );
		}

		function toggle( isPressed ) {
			if ( isPressed ) {
				start();
			} else {
				onClose();
			}
		}

		return {
			viewAudioArticles,
			showUnavailable,
			audioPlayer,
			playbackRate,
			isPlaying,
			isLoading,
			currentTime,
			duration,
			isVisible,
			isChecking,
			audioSet,
			onDurationChange,
			onTimeUpdate,
			onPlay,
			onPause,
			onEnded,
			onError,
			hasError,
			onProgress,
			onCanPlay,
			onLoadStart,
			onWaiting,
			onPlaying,
			onIndexChange,
			onReturnToHighlight,
			sectionTitle,
			play,
			pause,
			onClose,
			toggle,
			seekTo,
			setPlaybackRate,
			speaker,
			showCoachMark,
			start,
			dismiss,
			dismissAndFocus,
			cdxIconVolumeUp,
			cdxIconClose,
			teleportTarget,
			seekOffsetSeconds: SEEK_OFFSET_SECONDS
		};
	}
} );
</script>

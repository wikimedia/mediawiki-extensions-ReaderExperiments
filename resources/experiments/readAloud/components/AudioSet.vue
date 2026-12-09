<template>
	<!-- Just a redundant root node, as needed by VueJS -->
	<template v-if="src"></template>
</template>

<script>
const { defineComponent, onUnmounted, ref, watch } = require( 'vue' );

// @vue/component
module.exports = exports = defineComponent( {
	name: 'AudioSet',
	props: {
		src: {
			type: Array,
			required: true
		},
		// @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/autoplay
		autoplay: {
			type: Boolean,
			default: false
		},
		// @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/preload
		preload: {
			type: String,
			default: 'auto',
			validator: function ( value ) {
				return [ 'none', 'metadata', 'auto', '' ].includes( value );
			}
		},
		// @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement/playbackRate
		playbackRate: {
			type: Number,
			default: 1
		}
	},
	emits: [
		'durationchange',
		'timeupdate',
		'play',
		'pause',
		'ended',
		'progress',
		'canplay',
		'canplaythrough',
		'loadstart',
		'waiting',
		'playing',
		'indexchange',
		'error'
	],
	setup( props, { emit } ) {
		let audios = [];
		let canPlayThroughs = [];
		let durations = [];
		let cumulativeDurations = [];
		let cumulativeBuffers = [];
		let activeAudioIndex = 0;
		let internalCurrentTime = 0;

		const currentTime = ref( 0 );
		const duration = ref( 0 );
		const buffered = ref( {
			length: 0,
			start: ( i ) => cumulativeBuffers[ i ].start,
			end: ( i ) => cumulativeBuffers[ i ].end }
		);

		function setActiveAudioIndex( index ) {
			if ( index === activeAudioIndex ) {
				return;
			}

			activeAudioIndex = index;
			emit( 'indexchange', index );
		}

		function reset() {
			// Explicitly stop & destroy active audio that may be playing
			audios.forEach( ( audio, i ) => {
				audio.pause();
				delete audios[ i ];
			} );
			audios = [];
			canPlayThroughs = [];
			durations = [];
			cumulativeDurations = [];
			cumulativeBuffers = [];
			activeAudioIndex = 0;
			internalCurrentTime = 0;
		}
		onUnmounted( () => reset() );

		let bufferIntervalId;
		function updateBuffer() {
			clearInterval( bufferIntervalId );

			const previous = cumulativeBuffers;
			cumulativeBuffers = [];

			for ( let j = 0; j < audios.length; j++ ) {
				for ( let k = 0; k < audios[ j ].buffered.length; k++ ) {
					if ( j > 0 && cumulativeDurations[ j - 1 ] === undefined ) {
						// If duration is not yet known, we can't reliably report on
						// buffered ranges in this audio file or any after - ignore
						// for now.
						break;
					}
					const start = audios[ j ].buffered.start( k ) + ( cumulativeDurations[ j - 1 ] || 0 );
					const end = audios[ j ].buffered.end( k ) + ( cumulativeDurations[ j - 1 ] || 0 );
					if (
						cumulativeBuffers.length > 0 &&
						cumulativeBuffers[ cumulativeBuffers.length - 1 ].end === start
					) {
						cumulativeBuffers[ cumulativeBuffers.length - 1 ].end = end;
					} else {
						cumulativeBuffers.push( { start, end } );
					}
				}
			}

			if ( previous !== cumulativeBuffers ) {
				buffered.value.length = cumulativeBuffers.length;
				emit( 'progress' );
			}

			// Poll every 100s. Ideally, we wouldn't need this and just rely on each
			// audio's "progress" event, but those only fire "while" loading and are
			// not guaranteed to also fire when complete. As a result, if the last
			// bit of audio does not fire a progress event when it's done, we may
			// have a gap in our reported buffer somewhere. So until we're fully done,
			// we'll continue polling the buffers to assemble an accurate picture!
			if ( cumulativeBuffers.length > 1 ) {
				bufferIntervalId = setInterval( () => updateBuffer(), 100 );
			}
		}

		function onAudioError( error ) {
			// play() rejects with AbortError when pause() or a reset interrupts it before playback starts. That is expected, not a playback failure.
			if ( error && error.name === 'AbortError' ) {
				return;
			}
			emit( 'error', error );
		}

		watch(
			() => props.src,
			( src ) => {
				reset();

				// Initialize new audios
				audios = src.map( ( value ) => {
					const audio = new Audio();
					audio.playbackRate = props.playbackRate;
					// Don't preload all files at once - we'll coordinate that later
					audio.preload = 'none';
					audio.src = value;
					return audio;
				} );
				if ( audios.length <= 0 ) {
					return;
				}

				// Calculate derivative data & relay relevant events
				audios[ 0 ].addEventListener( 'loadstart', () => emit( 'loadstart' ) );
				audios[ 0 ].addEventListener( 'canplay', () => emit( 'canplay' ) );
				audios[ audios.length - 1 ].addEventListener( 'ended', () => emit( 'ended' ) );
				audios.forEach( ( audio, i ) => {
					audio.addEventListener( 'durationchange', () => {
						durations[ i ] = audio.duration;
						for ( let j = 0; j < durations.length; j++ ) {
							cumulativeDurations[ j ] = ( cumulativeDurations[ j - 1 ] || 0 ) + ( durations[ j ] || 0 );
						}
						duration.value = cumulativeDurations[ cumulativeDurations.length - 1 ];
						emit( 'durationchange' );
					} );

					audio.addEventListener( 'timeupdate', () => {
						internalCurrentTime = ( cumulativeDurations[ i - 1 ] || 0 ) + audio.currentTime;
						currentTime.value = internalCurrentTime;
						emit( 'timeupdate' );
					} );

					audio.addEventListener( 'progress', () => updateBuffer() );

					audio.addEventListener( 'play', () => {
						if ( i > 0 && audio.currentTime === 0 ) {
							// Don't emit automatic starts that are the result of the previous
							// section having ended; only initial start and manual pause/play
							return;
						}
						emit( 'play' );
					} );

					audio.addEventListener( 'canplaythrough', () => {
						canPlayThroughs[ i ] = true;
						if ( i > 0 ) {
							// Don't emit canplaythrough for subsequent audio files
							return;
						}
						emit( 'canplaythrough' );
					} );

					audio.addEventListener( 'playing', () => emit( 'playing' ) );
					audio.addEventListener( 'pause', () => emit( 'pause' ) );
					audio.addEventListener( 'waiting', () => emit( 'waiting' ) );
					audio.addEventListener( 'error', () => {
						// Only raise error for failure in active audio section.
						// This enables normal, uninterrupted playback for the user
						// up until the problematic section audio.
						if ( i === activeAudioIndex ) {
							onAudioError( audio.error );
						}
					} );
				} );

				// Optimize preloading of audio files
				function maybePreloadMetadata( i ) {
					// Metadata can be preloaded as soon as the current file is expected
					// to play-through just fine and the previous file's metadata (duration)
					// is available
					if (
						audios[ i ] &&
						[ 'none' ].includes( audios[ i ].preload ) &&
						[ 'metadata', 'auto', '' ].includes( props.preload ) &&
						canPlayThroughs[ activeAudioIndex ] &&
						durations[ i - 1 ] !== undefined
					) {
						audios[ i ].preload = 'metadata';
					}
				}
				function maybePreloadAuto( i ) {
					// Auto can be preloaded as soon as the current file is expected
					// to play-through just fine, so is the previous file, and we are
					// within a minute of this having to be played
					if (
						audios[ i ] &&
						[ 'none', 'metadata' ].includes( audios[ i ].preload ) &&
						[ 'auto', '' ].includes( props.preload ) &&
						canPlayThroughs[ activeAudioIndex ] &&
						canPlayThroughs[ i - 1 ] &&
						internalCurrentTime + 60 > ( cumulativeDurations[ i - 1 ] || 0 )
					) {
						audios[ i ].preload = 'auto';
					}
				}
				audios.forEach( ( audio, i ) => {
					const nextIndex = i + 1;
					if ( nextIndex < audios.length ) {
						[ 'durationchange', 'canplaythrough', 'timeupdate' ].forEach( ( event ) => {
							audio.addEventListener( event, () => {
								// Allow preload as soon as reasonably possible
								maybePreloadMetadata( nextIndex );
								maybePreloadAuto( nextIndex );
							} );
						} );
					}
				} );
				audios[ 0 ].preload = props.preload;

				// Queue up audio files in order, to play right after one another
				activeAudioIndex = 0;
				audios.forEach( ( audio, i ) => {
					const nextIndex = i + 1;
					audio.addEventListener( 'ended', () => {
						if ( nextIndex < audios.length ) {
							setActiveAudioIndex( nextIndex );
							audios[ nextIndex ].currentTime = 0;
							audios[ nextIndex ].play().catch( ( error ) => onAudioError( error ) );
							// This event listener is not bound until the section has actually
							// begun, to prevent emitting spurious in-between play events
							audios[ nextIndex ].addEventListener( 'play', () => emit( 'play' ) );
						} else {
							setActiveAudioIndex( 0 );
							audios[ activeAudioIndex ].currentTime = 0;
						}
					} );
				} );
				audios[ 0 ].autoplay = props.autoplay;
			},
			{ immediate: true }
		);

		watch(
			currentTime,
			( time ) => {
				if ( time === internalCurrentTime ) {
					// This is an "internal" time change; i.e. we are keeping track of the
					// current time so that it can be read. There is no need to act.
					return;
				}

				internalCurrentTime = time;

				// This is an external time change: currentTime has explicitly been set to
				// a different value & we'll seek the audio to the relevant position.
				const index = cumulativeDurations.findIndex( ( d ) => d >= time );
				if ( index >= 0 ) {
					audios[ index ].currentTime = time - ( cumulativeDurations[ index - 1 ] || 0 );
					if ( index !== activeAudioIndex ) {
						const wasPlaying = !audios[ activeAudioIndex ].paused;
						audios[ activeAudioIndex ].pause();
						setActiveAudioIndex( index );
						if ( wasPlaying ) {
							audios[ index ].play().catch( ( error ) => onAudioError( error ) );
						}
					}
				} else {
					// Hit the end: pause (a.k.a. stop) and advance to the end
					audios[ activeAudioIndex ].pause();
					audios[ activeAudioIndex ].currentTime = cumulativeDurations[ activeAudioIndex ];
				}
			}
		);

		watch(
			() => props.playbackRate,
			( rate ) => {
				audios.forEach( ( audio ) => ( audio.playbackRate = rate ) );
			},
			{ immediate: true }
		);

		function play() {
			return audios[ activeAudioIndex ].play().catch( ( error ) => onAudioError( error ) );
		}

		function pause() {
			audios[ activeAudioIndex ].pause();
		}

		/**
		 * Get the playback position inside the active audio file.
		 *
		 * Captions have times from the start of their own file, so they need this
		 * position, not the total time of all files. The value is read directly
		 * from the audio element: it is more recent than the last timeupdate event.
		 *
		 * @return {{index: number, time: number}|null} Null if there is no audio.
		 */
		function getSectionPosition() {
			const audio = audios[ activeAudioIndex ];
			if ( !audio ) {
				return null;
			}
			return { index: activeAudioIndex, time: audio.currentTime };
		}

		return {
			/* eslint-disable vue/no-unused-properties */
			play,
			pause,
			getSectionPosition,
			currentTime,
			duration,
			buffered
			/* eslint-enable vue/no-unused-properties */
		};
	}
} );
</script>

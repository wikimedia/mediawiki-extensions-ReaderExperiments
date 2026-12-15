/*
 * Follow the highlighter's active range until the reader scrolls manually.
 * Center the first range, then scroll when only three lines remain above the toolbar.
 */
const { expandSectionOf } = require( './articleSections.js' );

function getReadingViewportBottom() {
	const toolbar = document.querySelector( '.ext-readerExperiments-readAloud__playback-toolbar' );
	if ( !toolbar ) {
		return window.innerHeight;
	}
	const toolbarRect = toolbar.getBoundingClientRect();
	if ( !toolbarRect.height || toolbarRect.top >= window.innerHeight ) {
		return window.innerHeight;
	}
	return Math.max( 0, toolbarRect.top );
}

function getReadingLineHeight( range, rect ) {
	let element = range.startContainer.parentElement;
	// Inline links and bold text can report "normal" even when the paragraph
	// has explicit line spacing. Use the containing block's line height.
	while ( element ) {
		const style = getComputedStyle( element );
		if ( style.display !== 'inline' && style.display !== 'contents' ) {
			const normalLineHeight = parseFloat( style.fontSize ) * 1.2;
			return parseFloat( style.lineHeight ) || normalLineHeight || rect.height;
		}
		element = element.parentElement;
	}
	return rect.height;
}

function shouldCenterReadingWord( range, rect, isInitialMatch, viewportBottom ) {
	const lineHeight = getReadingLineHeight( range, rect );
	// Scroll on the third-from-bottom line: only two complete lines fit below it.
	const isNearViewportBottom = rect.bottom + 2 * lineHeight >= viewportBottom;
	const isAboveViewport = rect.bottom < 0;
	return isInitialMatch || isNearViewportBottom || isAboveViewport;
}

function disableFollowingAfterUnexpectedScroll( state ) {
	if ( !state.scrolling && Math.abs( window.scrollY - state.expectedScroll ) > 1 ) {
		state.enabled = false;
	}
}

function finishReadingScroll( state ) {
	clearTimeout( state.scrollTimer );
	if ( state.scrolling ) {
		state.scrolling = false;
		// The browser may clamp the destination at the end of the page.
		state.expectedScroll = window.scrollY;
	}
}

function scrollToReadingWordIfNeeded( state, range ) {
	if ( !range || !state.enabled || state.scrolling ) {
		return;
	}
	const rect = range.getBoundingClientRect();
	const viewportBottom = getReadingViewportBottom();
	if ( !rect.height || !viewportBottom ||
		!shouldCenterReadingWord( range, rect, state.initial, viewportBottom )
	) {
		return;
	}
	state.initial = false;
	const wordCenter = window.scrollY + rect.top + rect.height / 2;
	const scrollTop = Math.max( 0, wordCenter - viewportBottom / 2 );
	state.scrolling = true;
	// Also release a clamped scroll that produces no scroll events.
	state.scrollTimer = setTimeout( () => finishReadingScroll( state ), 150 );
	window.scrollTo( { top: scrollTop, behavior: 'smooth' } );
	state.expectedScroll = window.scrollY;
	// No animation is needed when already at the destination.
	if ( Math.abs( window.scrollY - scrollTop ) <= 1 ) {
		finishReadingScroll( state );
	}
}

function isRangeVisible( range ) {
	return Boolean( range && range.getBoundingClientRect().height );
}

/**
 * Return to the highlighted word and follow it again.
 * Does nothing while autoscroll is active and the word is visible.
 * Expands the highlighted word's section if the reader collapsed it.
 *
 * @param {Object} state Playback session state
 */
function resumeFollowing( state ) {
	if ( state.disposed || ( state.enabled && isRangeVisible( state.range ) ) ) {
		return;
	}
	if ( state.range ) {
		expandSectionOf( state.range.startContainer );
	}
	state.enabled = true;
	// Center the current word, or the next one if no word is being spoken.
	state.initial = true;
	state.expectedScroll = window.scrollY;
	scrollToReadingWordIfNeeded( state, state.range );
}

/**
 * Create a scrolling session. Caption loading and timing belong to the highlighter.
 *
 * @return {{update: function(Range|null): void, resume: function(): void,
 *  destroy: function(): void}}
 */
function followReading() {
	const state = {
		enabled: true,
		initial: true,
		disposed: false,
		range: null,
		scrolling: false,
		expectedScroll: window.scrollY
	};
	const finishScroll = finishReadingScroll.bind( null, state );
	const onScroll = () => {
		if ( state.scrolling ) {
			// Fallback for browsers without scrollend support.
			clearTimeout( state.scrollTimer );
			state.scrollTimer = setTimeout( finishScroll, 150 );
		} else {
			disableFollowingAfterUnexpectedScroll( state );
		}
	};
	const interruptScroll = () => {
		finishScroll();
		state.enabled = false;
	};
	const onKeyDown = ( event ) => {
		const target = event.target;
		if ( event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey ||
			( target.closest && target.closest(
				'input, textarea, select, button, [contenteditable]'
			) )
		) {
			return;
		}
		if ( [ 'ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ' ].includes( event.key ) ) {
			interruptScroll();
		}
	};
	window.addEventListener( 'scroll', onScroll, { passive: true } );
	window.addEventListener( 'scrollend', finishScroll );
	window.addEventListener( 'wheel', interruptScroll, { passive: true } );
	window.addEventListener( 'touchmove', interruptScroll, { passive: true } );
	window.addEventListener( 'keydown', onKeyDown );
	return {
		update( range ) {
			disableFollowingAfterUnexpectedScroll( state );
			state.range = range;
			scrollToReadingWordIfNeeded( state, range );
		},
		resume() {
			resumeFollowing( state );
		},
		destroy() {
			state.disposed = true;
			state.enabled = false;
			clearTimeout( state.scrollTimer );
			window.removeEventListener( 'scroll', onScroll );
			window.removeEventListener( 'scrollend', finishScroll );
			window.removeEventListener( 'wheel', interruptScroll );
			window.removeEventListener( 'touchmove', interruptScroll );
			window.removeEventListener( 'keydown', onKeyDown );
		}
	};
}

module.exports = { followReading };

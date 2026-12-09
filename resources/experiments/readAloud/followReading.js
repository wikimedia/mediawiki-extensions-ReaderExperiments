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
	if ( Math.abs( window.scrollY - state.expectedScroll ) > 1 ) {
		state.enabled = false;
	}
}

function scrollToReadingWordIfNeeded( state, range ) {
	if ( !range || !state.enabled ) {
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
	window.scrollTo( { top: scrollTop, behavior: 'instant' } );
	state.expectedScroll = window.scrollY;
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
		expectedScroll: window.scrollY
	};
	const onScroll = disableFollowingAfterUnexpectedScroll.bind( null, state );
	window.addEventListener( 'scroll', onScroll, { passive: true } );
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
			window.removeEventListener( 'scroll', onScroll );
		}
	};
}

module.exports = { followReading };

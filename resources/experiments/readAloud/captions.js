/**
 * Parse WebVTT caption files.
 *
 * The text-to-speech pipeline outputs two caption files for each section:
 * - `<section>.vtt` has one cue for each spoken word
 * - `<section>.paragraphs.vtt` has one cue for each spoken paragraph. The cue
 *   text is a key: the first 120 characters of the paragraph as it appears on
 *   the page, without citation markers
 *
 * Each cue in these files is a timing line followed by text lines. This parser
 * supports only that subset of WebVTT.
 * Spec: https://www.w3.org/TR/webvtt1/
 */

/**
 * @typedef {Object} Cue
 * @property {number} start Start time in seconds.
 * @property {number} end End time in seconds.
 * @property {string} text Cue text. Lines are joined with a space.
 */

const TIMING_SEPARATOR = ' --> ';
const TIMESTAMP_PATTERN = /^(?:(\d+):)?(\d{2}):(\d{2})\.(\d{3})$/;

/**
 * Convert a WebVTT timestamp to seconds.
 *
 * @param {string} timestamp For example `00:01:02.345` or `01:02.345`.
 * @return {number|null} Seconds, or null if the timestamp is not valid.
 */
function parseTimestamp( timestamp ) {
	const match = TIMESTAMP_PATTERN.exec( timestamp.trim() );
	if ( !match ) {
		return null;
	}

	const hours = match[ 1 ] ? Number( match[ 1 ] ) : 0;
	const minutes = Number( match[ 2 ] );
	const seconds = Number( match[ 3 ] );
	const milliseconds = Number( match[ 4 ] );
	if ( minutes > 59 || seconds > 59 ) {
		return null;
	}

	return hours * 3600 + minutes * 60 + seconds + milliseconds / 1000;
}

/**
 * Parse the timing line of a cue.
 *
 * @param {string} line For example `00:00:00.040 --> 00:00:00.100`.
 * @return {{start: number, end: number}|null} Null if the line is not a valid timing line.
 */
function parseTimingLine( line ) {
	const timestamps = line.split( TIMING_SEPARATOR );
	if ( timestamps.length !== 2 ) {
		return null;
	}

	const start = parseTimestamp( timestamps[ 0 ] );
	const end = parseTimestamp( timestamps[ 1 ] );
	if ( start === null || end === null || end < start ) {
		return null;
	}

	return { start, end };
}

/**
 * Parse a WebVTT file.
 *
 * @param {string} vttText Contents of the file.
 * @return {Cue[]} Cues sorted by start time. An empty array if the file is not valid WebVTT.
 */
function parseVtt( vttText ) {
	if ( typeof vttText !== 'string' ) {
		return [];
	}

	// Remove the byte order mark and normalize line endings.
	const lines = vttText.replace( /^\uFEFF/, '' ).replace( /\r\n?/g, '\n' ).split( '\n' );
	if ( !/^WEBVTT(?:[ \t].*)?$/.test( lines[ 0 ] ) ) {
		return [];
	}

	// Cues are separated by one or more empty lines.
	const blocks = [];
	let blockLines = [];
	for ( const line of lines.slice( 1 ) ) {
		if ( line.trim() === '' ) {
			if ( blockLines.length ) {
				blocks.push( blockLines );
				blockLines = [];
			}
		} else {
			blockLines.push( line );
		}
	}
	if ( blockLines.length ) {
		blocks.push( blockLines );
	}

	const cues = [];
	for ( const block of blocks ) {
		// The first line is the timing line. The other lines are the text.
		const timing = parseTimingLine( block[ 0 ] );
		if ( !timing ) {
			continue;
		}
		cues.push( {
			start: timing.start,
			end: timing.end,
			text: block.slice( 1 ).join( ' ' ).trim()
		} );
	}

	// Keep the file order for cues that start at the same time.
	return cues
		.map( ( cue, index ) => ( { cue, index } ) )
		.sort( ( a, b ) => a.cue.start - b.cue.start || a.index - b.index )
		.map( ( entry ) => entry.cue );
}

/**
 * Find the cue that is active at a given time.
 *
 * If the time is in a silence between two cues, return the previous cue, so the
 * highlight does not flicker between words.
 *
 * @param {Cue[]} cues Cues sorted by start time.
 * @param {number} time Time in seconds.
 * @return {number} Index of the cue, or -1 if the time is before the first cue.
 */
function findCueIndex( cues, time ) {
	let low = 0;
	let high = cues.length - 1;
	let found = -1;
	while ( low <= high ) {
		const middle = Math.floor( ( low + high ) / 2 );
		if ( cues[ middle ].start <= time ) {
			found = middle;
			low = middle + 1;
		} else {
			high = middle - 1;
		}
	}

	return found;
}

module.exports = {
	parseTimestamp,
	parseVtt,
	findCueIndex
};

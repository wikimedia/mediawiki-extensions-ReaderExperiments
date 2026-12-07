/**
 * Find the page blocks that belong to a Read Aloud section.
 *
 * Each section of the TTS manifest has its own audio, including subsections.
 * So a section covers the page content from its heading to the next heading
 * of any level, not to the end of the MobileFrontend section.
 */

/**
 * @typedef {Object} ManifestSection
 * @property {string} section_id For example `lead` or `phylogeny-and-evolution`.
 * @property {string} title For example `Phylogeny and evolution`.
 * @property {number} level 1 for the lead, 2 for `h2`, 3 for `h3` and so on.
 */

const { UNSPOKEN_SELECTOR } = require( './unspokenContent.js' );

const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6';

/**
 * Find the headings of the page that are spoken, in document order.
 *
 * Headings in unspoken containers, such as tables and navboxes, are left out.
 * They do not start or end a section.
 *
 * @param {Element} contentRoot The article content, for example `.mw-parser-output`.
 * @return {Element[]}
 */
function findSpokenHeadings( contentRoot ) {
	return Array.from( contentRoot.querySelectorAll( HEADING_SELECTOR ) )
		.filter( ( heading ) => !heading.closest( UNSPOKEN_SELECTOR ) );
}

/** Elements that can be spoken paragraphs. */
const BLOCK_SELECTOR = 'p, li, dd, blockquote';

/**
 * Compare a heading with a section title.
 *
 * @param {Element} heading
 * @param {string} title
 * @return {boolean}
 */
function isHeadingOf( heading, title ) {
	return heading.id === title.replace( / /g, '_' ) ||
		heading.textContent.trim() === title;
}

/**
 * Find the headings of the sections, in the order of the manifest.
 *
 * Two sections can have the same title, for example "Gameplay > Four Swords"
 * and "Plot > Four Swords". Thus the search for the heading of a section
 * starts after the heading of the previous section.
 *
 * @param {Element} contentRoot The article content, for example `.mw-parser-output`.
 * @param {ManifestSection[]} sections The sections of the manifest, in order.
 * @return {Array<Element|null>} One entry for each section.
 *  Null for the lead, or if the page has no such heading.
 */
function findSectionHeadings( contentRoot, sections ) {
	const headings = findSpokenHeadings( contentRoot );
	let searchStart = 0;
	return sections.map( ( section ) => {
		if ( section.level <= 1 ) {
			return null;
		}
		const headingTag = `H${ section.level }`;
		const headingIndex = headings.findIndex( ( heading, index ) => (
			index >= searchStart &&
			heading.tagName === headingTag &&
			isHeadingOf( heading, section.title )
		) );
		if ( headingIndex === -1 ) {
			return null;
		}
		searchStart = headingIndex + 1;
		return headings[ headingIndex ];
	} );
}

/**
 * Check whether a node comes after another node in the document.
 *
 * @param {Node} node
 * @param {Node} reference
 * @return {boolean}
 */
function isAfter( node, reference ) {
	// eslint-disable-next-line no-bitwise
	return Boolean( reference.compareDocumentPosition( node ) & Node.DOCUMENT_POSITION_FOLLOWING );
}

/**
 * Find the blocks of a section, in document order.
 *
 * Blocks in unspoken containers, such as tables and infoboxes, are left out.
 * If a block is inside another block, only the outer block is kept, so no text
 * is in two blocks.
 *
 * @param {Element} contentRoot The article content, such as `.mw-parser-output`.
 * @param {ManifestSection[]} sections The sections of the manifest, in order.
 * @param {number} sectionIndex The index of the section in `sections`.
 * @return {Element[]} An empty array if the page has no such section.
 */
function findSectionBlocks( contentRoot, sections, sectionIndex ) {
	const section = sections[ sectionIndex ];
	const sectionsUpToThis = sections.slice( 0, sectionIndex + 1 );
	const heading = findSectionHeadings( contentRoot, sectionsUpToThis )[ sectionIndex ];
	if ( section.level > 1 && !heading ) {
		return [];
	}
	const headings = findSpokenHeadings( contentRoot );
	const nextHeading = heading ?
		headings[ headings.indexOf( heading ) + 1 ] :
		headings[ 0 ];

	return Array.from( contentRoot.querySelectorAll( BLOCK_SELECTOR ) ).filter( ( block ) => (
		( !heading || isAfter( block, heading ) ) &&
		( !nextHeading || isAfter( nextHeading, block ) ) &&
		!block.closest( UNSPOKEN_SELECTOR ) &&
		!( block.parentElement && block.parentElement.closest( BLOCK_SELECTOR ) )
	) );
}

/**
 * Expand the collapsed MobileFrontend section that contains a node.
 *
 * MobileFrontend collapses the sections of the page on mobile. A highlight
 * inside a collapsed section is not visible.
 *
 * MobileFrontend (sectionCollapsing.js) adds the `mf-collapsible-heading`
 * class to the `.mw-heading` wrapper and the `mf-collapsible-content` class to
 * the next element. It hides the content with the `hidden` attribute.
 * The page must have Parsoid HTML.
 *
 * @param {Node} node
 */
function expandSectionOf( node ) {
	const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
	const content = element && element.closest( '.mf-collapsible-content' );
	if ( !content || !content.hasAttribute( 'hidden' ) ) {
		return;
	}
	const heading = content.previousElementSibling;
	if ( heading && heading.matches( '.mf-collapsible-heading' ) ) {
		// The click goes up to the heading. MobileFrontend then expands the section.
		const toggle = heading.querySelector( 'button.mf-collapsible-toggle' ) || heading;
		toggle.click();
	}
}

module.exports = {
	findSectionHeadings,
	findSectionBlocks,
	expandSectionOf
};

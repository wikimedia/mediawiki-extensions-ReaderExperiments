const {
	findSectionHeadings,
	findSectionBlocks,
	expandSectionOf
} = require( '../../resources/experiments/readAloud/articleSections.js' );

// A simplified copy of Parsoid HTML after MobileFrontend makes the sections collapsible.
const ARTICLE_HTML = `
<div class="mw-parser-output">
	<section data-mw-section-id="0">
		<div class="hatnote"><p>Not to be confused with other sharks.</p></div>
		<table class="infobox"><tr><td><p>Infobox text</p></td></tr></table>
		<p id="lead-1">Lead paragraph one.</p>
		<p id="lead-2">Lead paragraph two.</p>
		<table class="navbox"><tr><td><h2 id="Navbox_heading">Navbox heading</h2></td></tr></table>
		<p id="lead-3">Lead paragraph three.</p>
	</section>
	<section data-mw-section-id="1" aria-labelledby="Phylogeny_and_evolution">
		<div class="mw-heading mw-heading2 mf-collapsible-heading">
			<h2 id="Phylogeny_and_evolution">Phylogeny and evolution</h2>
			<button type="button" class="mf-collapsible-toggle" aria-expanded="true"></button>
		</div>
		<div class="mw-collapsible-content mf-collapsible-content">
			<p id="phylogeny-1">Phylogeny paragraph.</p>
			<figure><figcaption><p>Caption</p></figcaption></figure>
			<ul><li id="phylogeny-item"><p>List item with a paragraph.</p></li></ul>
		</div>
	</section>
	<section data-mw-section-id="2" aria-labelledby="Biology_and_ecology">
		<div class="mw-heading mw-heading2 mf-collapsible-heading">
			<h2 id="Biology_and_ecology">Biology and ecology</h2>
			<button type="button" class="mf-collapsible-toggle" aria-expanded="false"></button>
		</div>
		<div class="mw-collapsible-content mf-collapsible-content" hidden="until-found">
			<p id="biology-1">Biology paragraph.</p>
			<section data-mw-section-id="3" aria-labelledby="Feeding">
				<div class="mw-heading mw-heading3"><h3 id="Feeding">Feeding</h3></div>
				<p id="feeding-1">Feeding paragraph.</p>
			</section>
		</div>
	</section>
</div>`;

function ids( elements ) {
	return elements.map( ( element ) => element.id );
}

describe( 'articleSections', () => {
	let contentRoot;

	beforeEach( () => {
		document.body.innerHTML = ARTICLE_HTML;
		contentRoot = document.querySelector( '.mw-parser-output' );
	} );

	/**
	 * Find the blocks of a section that is the only section of the manifest.
	 *
	 * @param {Object} section
	 * @return {string[]} The ids of the blocks.
	 */
	function blockIdsOf( section ) {
		return ids( findSectionBlocks( contentRoot, [ section ], 0 ) );
	}

	describe( 'findSectionHeadings', () => {
		it( 'finds a heading by its id', () => {
			const [ heading ] = findSectionHeadings( contentRoot, [ { title: 'Phylogeny and evolution', level: 2 } ] );
			expect( heading.id ).toBe( 'Phylogeny_and_evolution' );
		} );

		it( 'finds a heading by its text', () => {
			document.getElementById( 'Feeding' ).id = 'Feeding_2';
			const [ heading ] = findSectionHeadings( contentRoot, [ { title: 'Feeding', level: 3 } ] );
			expect( heading.id ).toBe( 'Feeding_2' );
		} );

		it( 'finds only headings of the same level', () => {
			expect( findSectionHeadings( contentRoot, [ { title: 'Feeding', level: 2 } ] ) ).toEqual( [ null ] );
		} );

		it( 'does not find a heading in an unspoken container', () => {
			expect( findSectionHeadings( contentRoot, [ { title: 'Navbox heading', level: 2 } ] ) ).toEqual( [ null ] );
		} );

		it( 'returns null for the lead', () => {
			expect( findSectionHeadings( contentRoot, [ { title: 'Lead', level: 1 } ] ) ).toEqual( [ null ] );
		} );

		it( 'does not look for a heading before the heading of the previous section', () => {
			const headings = findSectionHeadings( contentRoot, [
				{ title: 'Biology and ecology', level: 2 },
				{ title: 'Phylogeny and evolution', level: 2 },
				{ title: 'Feeding', level: 3 }
			] );
			// The page has no "Phylogeny and evolution" heading after "Biology and ecology".
			expect( headings.map( ( heading ) => heading && heading.id ) )
				.toEqual( [ 'Biology_and_ecology', null, 'Feeding' ] );
		} );
	} );

	describe( 'findSectionBlocks', () => {
		it( 'finds the lead paragraphs without the hatnote and the infobox', () => {
			expect( blockIdsOf( { title: 'Lead', level: 1 } ) ).toEqual( [ 'lead-1', 'lead-2', 'lead-3' ] );
		} );

		it( 'keeps only the outer block and leaves out figures', () => {
			expect( blockIdsOf( { title: 'Phylogeny and evolution', level: 2 } ) )
				.toEqual( [ 'phylogeny-1', 'phylogeny-item' ] );
		} );

		it( 'stops a section at the heading of a subsection', () => {
			expect( blockIdsOf( { title: 'Biology and ecology', level: 2 } ) ).toEqual( [ 'biology-1' ] );
		} );

		it( 'finds the blocks of a subsection', () => {
			expect( blockIdsOf( { title: 'Feeding', level: 3 } ) ).toEqual( [ 'feeding-1' ] );
		} );

		it( 'finds no blocks for a section that is not on the page', () => {
			expect( blockIdsOf( { title: 'Missing', level: 2 } ) ).toEqual( [] );
		} );
	} );

	describe( 'expandSectionOf', () => {
		function listenToHeading( headingId ) {
			const headingClickHandler = jest.fn();
			document.getElementById( headingId ).closest( '.mf-collapsible-heading' )
				.addEventListener( 'click', headingClickHandler );
			return headingClickHandler;
		}

		it( 'clicks the toggle of a collapsed section', () => {
			const headingClickHandler = listenToHeading( 'Biology_and_ecology' );
			const toggleClickHandler = jest.fn();
			document.getElementById( 'Biology_and_ecology' ).nextElementSibling
				.addEventListener( 'click', toggleClickHandler );
			expandSectionOf( document.getElementById( 'biology-1' ) );
			expect( toggleClickHandler ).toHaveBeenCalledTimes( 1 );
			expect( headingClickHandler ).toHaveBeenCalledTimes( 1 );
		} );

		it( 'expands the section of a subsection', () => {
			const headingClickHandler = listenToHeading( 'Biology_and_ecology' );
			expandSectionOf( document.getElementById( 'feeding-1' ).firstChild );
			expect( headingClickHandler ).toHaveBeenCalledTimes( 1 );
		} );

		it( 'does not click the toggle of an expanded section', () => {
			const headingClickHandler = listenToHeading( 'Phylogeny_and_evolution' );
			expandSectionOf( document.getElementById( 'phylogeny-1' ) );
			expect( headingClickHandler ).not.toHaveBeenCalled();
		} );

		it( 'does nothing in the lead', () => {
			expect( () => expandSectionOf( document.getElementById( 'lead-1' ) ) ).not.toThrow();
		} );
	} );
} );

describe( 'articleSections with two sections of the same title', () => {
	// A simplified copy of "The Legend of Zelda: A Link to the Past and Four Swords".
	// MediaWiki adds "_2" to the id of the second heading with the same text.
	const DUPLICATE_TITLES_HTML = `
<div class="mw-parser-output">
	<section data-mw-section-id="0"><p id="lead-1">Lead paragraph.</p></section>
	<section data-mw-section-id="1">
		<div class="mw-heading mw-heading2"><h2 id="Gameplay">Gameplay</h2></div>
		<section data-mw-section-id="2">
			<div class="mw-heading mw-heading3"><h3 id="A_Link_to_the_Past"><i>A Link to the Past</i></h3></div>
			<p id="gameplay-link">Gameplay of A Link to the Past.</p>
		</section>
		<section data-mw-section-id="3">
			<div class="mw-heading mw-heading3"><h3 id="Four_Swords"><i>Four Swords</i></h3></div>
			<p id="gameplay-swords">Gameplay of Four Swords.</p>
		</section>
	</section>
	<section data-mw-section-id="4">
		<div class="mw-heading mw-heading2"><h2 id="Plot">Plot</h2></div>
		<section data-mw-section-id="5">
			<div class="mw-heading mw-heading3"><h3 id="A_Link_to_the_Past_2"><i>A Link to the Past</i></h3></div>
			<p id="plot-link">Plot of A Link to the Past.</p>
		</section>
		<section data-mw-section-id="6">
			<div class="mw-heading mw-heading3"><h3 id="Four_Swords_2"><i>Four Swords</i></h3></div>
			<p id="plot-swords">Plot of Four Swords.</p>
		</section>
	</section>
</div>`;

	// Like the real manifest, this one has no audio for "Gameplay > A Link to the Past"
	// and for the "Gameplay" and "Plot" headings.
	/* eslint-disable camelcase */
	const sections = [
		{ section_id: 'lead', title: 'Lead', level: 1 },
		{ section_id: 'four-swords', title: 'Four Swords', level: 3 },
		{ section_id: 'a-link-to-the-past-2', title: 'A Link to the Past', level: 3 },
		{ section_id: 'four-swords-2', title: 'Four Swords', level: 3 }
	];
	/* eslint-enable camelcase */
	let contentRoot;

	beforeEach( () => {
		document.body.innerHTML = DUPLICATE_TITLES_HTML;
		contentRoot = document.querySelector( '.mw-parser-output' );
	} );

	it( 'finds the heading of each section after the heading of the previous section', () => {
		expect( findSectionHeadings( contentRoot, sections ).map( ( heading ) => heading && heading.id ) )
			.toEqual( [ null, 'Four_Swords', 'A_Link_to_the_Past_2', 'Four_Swords_2' ] );
	} );

	it( 'finds the blocks of the second section with the same title', () => {
		expect( sections.map( ( section, index ) => ids( findSectionBlocks( contentRoot, sections, index ) ) ) )
			.toEqual( [ [ 'lead-1' ], [ 'gameplay-swords' ], [ 'plot-link' ], [ 'plot-swords' ] ] );
	} );
} );

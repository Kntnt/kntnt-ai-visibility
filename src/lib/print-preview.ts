import { Handler, Previewer, registerHandlers } from 'pagedjs';
import { m } from '#lib/paraglide/messages.js';
import { previewPageBox } from '#lib/print.ts';

// The Overview's print preview lays out its pages with Paged.js, from a copy
// of the page and the document's own style sheets, which it converts so that
// what they say of paper applies on screen. The browser then prints those
// pages, with no page margin of its own. Its components and its style element
// load with the Overview: this module, and Paged.js with it, only as the
// preview opens.

/** The fewest rows of a table that a page holds, at its foot and at its head. */
const fewestRows = 3;

/** Marks a style element of the preview's own, which neither Paged.js nor the preview switches off. */
const ownStyleMark = 'data-pagedjs-ignore';

/**
 * The preview's own style, which applies as the document's are switched off:
 * on screen, the preview over the whole window, which Paged.js's conversion
 * can't say, since it repeats an element of a fixed position on each page,
 * and the pages on a dark desk; on paper, the pages alone, one to a sheet,
 * without the preview's bar or anything of the page behind it. The preview
 * marks its element `data-print-preview`, and the element it lays the pages
 * out in `data-print-preview-pages`.
 */
const previewStyle = `
@media screen {
	[data-print-preview] {
		position: fixed;
		inset: 0;
		z-index: 50;
	}
	[data-print-preview] .pagedjs_pages {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 24px;
		padding: 24px 16px;
	}
	[data-print-preview] .pagedjs_page {
		flex: none;
		background: #fff;
		box-shadow: 0 2px 12px rgb(0 0 0 / 0.5);
	}
}
@media print {
	body > :not([data-print-preview]),
	[data-print-preview] > :not([data-print-preview-pages]) {
		display: none !important;
	}
	[data-print-preview],
	[data-print-preview-pages] {
		position: static !important;
		display: block !important;
		height: auto !important;
		overflow: visible !important;
		padding: 0 !important;
		background: none !important;
	}
}`;

/**
 * The document's own style sheets, in order, which the preview converts for
 * its pages: every style element and linked style sheet, except those of
 * Paged.js and of the preview, and those for the screen alone.
 */
function ownStyleSheets(): (HTMLLinkElement | HTMLStyleElement)[] {
	return Array.from(
		document.querySelectorAll<HTMLLinkElement | HTMLStyleElement>('link[rel="stylesheet"], style')
	).filter(
		(element) =>
			!element.hasAttribute('data-pagedjs-inserted-styles') &&
			!element.hasAttribute(ownStyleMark) &&
			!/\bscreen\b/.test(element.media)
	);
}

/**
 * Pages that Paged.js lays out from content, in an element of its own in the
 * one given. While they are shown, the document is styled by its style sheets
 * as Paged.js converts them, as on paper, and its own are switched off, so
 * that the screen's rules, such as those of the dark theme or of a wide
 * window, can't change the pages. `close` switches them on again.
 */
export class PagedPreview {
	/** The pages, once laid out, in order. */
	readonly pages: Promise<HTMLElement[]>;
	#previewer = new Previewer();
	#style = document.createElement('style');
	#switchedOff: CSSStyleSheet[] = [];
	#closed = false;

	constructor(content: DocumentFragment, into: HTMLElement) {
		this.#style.setAttribute(ownStyleMark, '');
		this.#style.textContent = previewStyle;
		document.head.append(this.#style);
		this.pages = this.#layOut(content, into);
	}

	async #layOut(content: DocumentFragment, into: HTMLElement): Promise<HTMLElement[]> {
		const { polisher, chunker } = this.#previewer;
		const own = ownStyleSheets();
		polisher.setup();
		this.#previewer.initializeHandlers();
		await polisher.add(
			...own.map((element) =>
				element instanceof HTMLLinkElement
					? element.href
					: { [location.href]: element.textContent ?? '' }
			),
			{ [location.href]: previewPageBox() }
		);
		if (this.#closed) {
			polisher.destroy();
			return [];
		}
		// Only now, so that the page is never without a style.
		for (const element of own) {
			if (element.sheet === null || element.sheet.disabled) continue;
			element.sheet.disabled = true;
			this.#switchedOff.push(element.sheet);
		}
		await chunker.flow(content, into);
		const pages = Array.from(into.querySelectorAll<HTMLElement>('.pagedjs_page'));
		for (const [i, page] of pages.entries()) {
			page.setAttribute('role', 'group');
			page.setAttribute('aria-label', m.page_number({ page: i + 1, pages: pages.length }));
		}
		return pages;
	}

	/** Takes the pages' styles away and gives the document its own again. */
	close() {
		this.#closed = true;
		this.#previewer.polisher.destroy();
		this.#style.remove();
		for (const sheet of this.#switchedOff) sheet.disabled = false;
		this.#switchedOff = [];
	}
}

/**
 * The content of the pages: a copy of the page as it is now, in the elements
 * given, after the print frame's header and footer, which the pages repeat in
 * their margins. What works only on screen becomes text, such as a button or
 * a link, and what is folded is unfolded. Each id gets a prefix, so that the
 * copy shares none with the page.
 */
export function copyForPaper(content: Element): DocumentFragment {
	const copy = document.createDocumentFragment();
	const frame = ['header', 'footer'].map((part) =>
		document.querySelector(`[data-print="${part}"]`)
	);
	for (const part of [...frame, ...content.children]) {
		if (part !== null) copy.append(part.cloneNode(true));
	}
	giveOwnIds(copy, 'paper-');
	for (const control of copy.querySelectorAll('button, a[href], details, summary')) {
		control.replaceWith(asText(control));
	}
	for (const element of copy.querySelectorAll('[tabindex]')) element.removeAttribute('tabindex');
	// A chart reads its days with the arrow keys, which a copy can't: it is a picture.
	for (const chart of copy.querySelectorAll('[role="application"]')) {
		chart.setAttribute('role', 'img');
	}
	for (const element of copy.querySelectorAll(
		'[role="tablist"], [role="tab"], [role="tabpanel"]'
	)) {
		element.removeAttribute('role');
	}
	return copy;
}

/** The attributes that a control keeps as text: its look, and whether it is hidden from assistive technology. */
const keptOfControl = /^(class|style|aria-hidden|data-.*)$/;

/** An element of plain text with the content of a control, such as a button, a link or a fold. */
function asText(control: Element): HTMLElement {
	const text = document.createElement(control.matches('details, summary') ? 'div' : 'span');
	for (const { name, value } of control.attributes) {
		if (keptOfControl.test(name)) text.setAttribute(name, value);
	}
	// A fold's summary heads what follows it, as a heading does, which the
	// style sheet can't say of the copy, as it is no summary any more.
	if (control.matches('summary')) text.dataset.breakAfter = 'avoid';
	text.append(...control.childNodes);
	return text;
}

/** The attributes that refer to elements by their ids. */
const idReferences = [
	'aria-activedescendant',
	'aria-controls',
	'aria-describedby',
	'aria-details',
	'aria-errormessage',
	'aria-flowto',
	'aria-labelledby',
	'aria-owns',
	'for',
	'headers',
	'list'
];

/** Gives each element with an id in the copy an id of its own, with a prefix, and each reference to it too. */
function giveOwnIds(copy: DocumentFragment, prefix: string) {
	const ids = new Map<string, string>();
	for (const element of copy.querySelectorAll('[id]')) {
		ids.set(element.id, `${prefix}${element.id}`);
		element.id = `${prefix}${element.id}`;
	}
	const renamed = (id: string) => ids.get(id) ?? id;
	for (const element of copy.querySelectorAll('*')) {
		for (const { name, value } of Array.from(element.attributes)) {
			if (idReferences.includes(name)) {
				element.setAttribute(name, value.split(/\s+/).map(renamed).join(' '));
			} else if ((name === 'href' || name === 'xlink:href') && value.startsWith('#')) {
				element.setAttribute(name, `#${renamed(value.slice(1))}`);
			} else if (value.includes('url(#')) {
				// Such as an SVG's clip path, in an attribute or a style.
				element.setAttribute(
					name,
					value.replace(/url\(#([^)]+)\)/g, (_, id: string) => `url(#${renamed(id)})`)
				);
			}
		}
	}
}

/**
 * Paged.js's layout of tables, made to do as the style sheet asks of a
 * browser that prints: a page breaks a table between rows, where at least
 * three rows stay and three go, or else before the table and its heading; the
 * table's header repeats on each page; and on each page after the first, the
 * table's heading comes again, saying that it is continued. Paged.js 0.5 does
 * the first in part and the second in name only, and not the third.
 */
class PrintedTables extends Handler {
	/**
	 * Takes away the rules that keep a table's first and last rows with their
	 * neighbours, which the style sheet sets for a browser that prints: in
	 * WebKit, Paged.js loops forever on them. `onOverflow` keeps the rows
	 * together instead.
	 */
	afterParsed(content: DocumentFragment) {
		const rules = ['breakBefore', 'breakAfter', 'previousBreakAfter', 'nextBreakBefore'];
		for (const row of content.querySelectorAll('tr')) {
			for (const rule of rules) if (row.dataset[rule] === 'avoid') delete row.dataset[rule];
		}
	}

	/**
	 * Moves a page break that Paged.js found in a table, or after a heading:
	 * a few rows earlier, or before the table and its heading, where too few
	 * rows would stay or go; and before the heading, which Paged.js doesn't
	 * keep with what follows it where that starts in another element.
	 */
	onOverflow(overflow: Range, rendered: HTMLElement): Range | undefined {
		return this.#inTable(overflow, rendered) ?? afterHeading(overflow, rendered);
	}

	/**
	 * A page break in a table moved where too few rows would stay or go: a few
	 * rows earlier, or before the table and its heading, if it starts on the
	 * page, after something else.
	 */
	#inTable(overflow: Range, rendered: HTMLElement): Range | undefined {
		const start =
			overflow.startContainer instanceof Element
				? overflow.startContainer
				: overflow.startContainer.parentElement;
		const table = start?.closest('table');
		const body = table?.tBodies[0];
		if (!start || !table || !body || !rendered.contains(table)) return;
		const source = this.#inSource(body);
		if (!(source instanceof HTMLTableSectionElement)) return;

		const rows = Array.from(body.rows);
		const staying = rowsStaying(overflow, start, table, body, rows);
		if (staying === undefined) return;
		const firstGoing = rows[staying] ?? rows[0];
		const sourceRows = Array.from(source.rows);
		const going =
			sourceRows.length -
			sourceRows.findIndex((row) => row.dataset.ref === firstGoing?.dataset.ref);

		if (staying >= fewestRows && going >= fewestRows) return;
		if (staying >= fewestRows) {
			const earlier = staying - (fewestRows - going);
			if (earlier >= fewestRows) return rangeFrom(rows[earlier], overflow);
		}
		// Too few rows would stay: the table goes whole, unless it continues from the page before.
		if (rows[0]?.dataset.ref !== sourceRows[0]?.dataset.ref) return;
		const block = blockOf(table, rendered);
		if (!hasContentBefore(block, rendered)) return;
		return rangeFrom(block, overflow);
	}

	/** Gives each table continued on a page its header, and its heading, saying that it is continued. */
	afterOverflowAdded(page: HTMLElement) {
		for (const table of page.querySelectorAll('table')) {
			const body = table.tBodies[0];
			const source = body && this.#inSource(body);
			if (!(source instanceof HTMLTableSectionElement)) continue;
			if (body.rows[0]?.dataset.ref === source.rows[0]?.dataset.ref) continue;
			this.#showHeader(table, body);
			this.#headContinued(table, page);
		}
	}

	/** The element of the content that a copy on a page was made from. */
	#inSource(element: Element): Element | null {
		const ref = element.getAttribute('data-ref');
		return ref === null ? null : this.chunker.source.querySelector(`[data-ref="${ref}"]`);
	}

	/**
	 * Shows the table's header, which Paged.js copies to the page but hides,
	 * with styles of each of its elements' own; or copies it, if it has not.
	 */
	#showHeader(table: HTMLTableElement, body: HTMLTableSectionElement) {
		const head = table.tHead;
		if (head === null) {
			const source = this.#inSource(table);
			if (source instanceof HTMLTableElement && source.tHead !== null) {
				table.insertBefore(source.tHead.cloneNode(true), body);
			}
			return;
		}
		const hiding = [
			'visibility',
			'margin-top',
			'margin-bottom',
			'padding-top',
			'padding-bottom',
			'border-top',
			'border-bottom',
			'line-height',
			'opacity'
		];
		for (const element of [head, ...head.querySelectorAll<HTMLElement | SVGElement>('*')]) {
			for (const property of hiding) element.style.removeProperty(property);
		}
	}

	/**
	 * Heads the table on the page with the heading before it in the content,
	 * saying that it is continued, where that heading stood: in the nearest of
	 * the heading's ancestors that the page holds, before what holds the table.
	 */
	#headContinued(table: HTMLTableElement, page: HTMLElement) {
		const source = this.#inSource(table);
		const heading = source && headingBefore(source, this.chunker.source);
		if (!heading) return;
		let holder: Element = page;
		for (let ancestor = heading.parentElement; ancestor; ancestor = ancestor.parentElement) {
			const ref = ancestor.getAttribute('data-ref');
			const copy = ref === null ? null : page.querySelector(`[data-ref="${ref}"]`);
			if (copy?.contains(table)) {
				holder = copy;
				break;
			}
		}
		const continued = document.createElement(heading.tagName);
		continued.className = heading.className;
		continued.textContent = m.table_continued({
			heading: (heading.textContent ?? '').replace(/\s+/g, ' ').trim()
		});
		holder.insertBefore(continued, childHolding(holder, table));
	}
}

/**
 * Paged.js 0.5, looking for where a page overflows, notes the width of each
 * element on its way as a property of the element, which an SVG element whose
 * `width` can only be read refuses in a module's strict mode, where Paged.js
 * runs here. Each such element on a page gets a property of its own for it.
 */
class NotedWidths extends Handler {
	renderNode(node: Node) {
		if (node instanceof Element) noteWidths(node);
	}

	afterOverflowAdded(page: HTMLElement) {
		noteWidths(page);
	}
}

/** Gives each SVG element in an element, and the element itself, a `width` that Paged.js can set. */
function noteWidths(element: Element) {
	for (const each of [element, ...element.querySelectorAll('*')]) {
		if (each instanceof SVGElement && 'width' in each && !Object.hasOwn(each, 'width')) {
			Object.defineProperty(each, 'width', { value: each.width, writable: true });
		}
	}
}

registerHandlers(PrintedTables, NotedWidths);

/**
 * How many of the table's rows on the page stay on it, where the overflow
 * starts: all those before the row it starts in, none where it starts in the
 * table's header, and none to say where it starts after the table's body.
 */
function rowsStaying(
	overflow: Range,
	start: Element,
	table: HTMLTableElement,
	body: HTMLTableSectionElement,
	rows: HTMLTableRowElement[]
): number | undefined {
	if (start === body) {
		for (
			let node: ChildNode | null = body.childNodes[overflow.startOffset];
			node;
			node = node.nextSibling
		) {
			if (node instanceof HTMLTableRowElement) return rows.indexOf(node);
		}
		return undefined;
	}
	if (start === table) {
		const at = table.childNodes[overflow.startOffset];
		const bodyFirst =
			at === undefined || at.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_PRECEDING;
		return bodyFirst ? undefined : 0;
	}
	if (body.contains(start)) {
		const row = start.closest('tr');
		return row === null ? undefined : rows.indexOf(row);
	}
	return 0;
}

/** An overflow that starts before a node instead, and ends where the overflow does. */
function rangeFrom(node: Node, overflow: Range): Range {
	const range = document.createRange();
	range.setStartBefore(node);
	range.setEnd(overflow.endContainer, overflow.endOffset);
	return range;
}

/**
 * A page break that starts after a heading, or a chain of them, moved to
 * before it, unless it is the first on the page.
 */
function afterHeading(overflow: Range, rendered: Element): Range | undefined {
	const { startContainer, startOffset } = overflow;
	let node: Node | null =
		startContainer instanceof Element
			? (startContainer.childNodes[startOffset] ?? null)
			: startOffset === 0
				? startContainer
				: null;
	let heading: Element | undefined;
	while (node && node !== rendered) {
		const before = shownBefore(node);
		if (before === null) node = node.parentNode;
		else if (before instanceof Element && goesWithNext(before)) node = heading = before;
		else break;
	}
	if (heading === undefined || !hasContentBefore(heading, rendered)) return;
	return rangeFrom(heading, overflow);
}

/** The sibling before a node that shows: an element with a height, or text that isn't blank. */
function shownBefore(node: Node): Node | null {
	for (let before = node.previousSibling; before; before = before.previousSibling) {
		if (
			before instanceof Element
				? before.getBoundingClientRect().height > 0
				: before.textContent?.trim()
		) {
			return before;
		}
	}
	return null;
}

/** Whether an element is one that its next sibling goes to a new page with: a heading, or a figure's caption. */
const goesWithNext = (element: Element) =>
	/^(H[1-6]|FIGCAPTION)$/.test(element.nodeName) ||
	element.getAttribute('data-break-after') === 'avoid';

/**
 * What goes to a new page with a table, where it goes whole: the outermost
 * element on the page that starts with it, with any heading before it.
 */
function blockOf(table: Element, rendered: Element): Element {
	let block = table;
	for (;;) {
		const before = block.previousElementSibling;
		if (before !== null && goesWithNext(before)) block = before;
		else if (before === null && block.parentElement && block.parentElement !== rendered) {
			block = block.parentElement;
		} else return block;
	}
}

/** Whether the page holds anything before an element, which it can then break before. */
function hasContentBefore(element: Element, rendered: Element): boolean {
	for (let node: Node | null = element; node && node !== rendered; node = node.parentNode) {
		for (let before = node.previousSibling; before; before = before.previousSibling) {
			if (
				before instanceof Element
					? before.getBoundingClientRect().height > 0
					: before.textContent?.trim()
			) {
				return true;
			}
		}
	}
	return false;
}

/** The heading before an element in the content, if any. */
function headingBefore(element: Element, content: DocumentFragment): Element | null {
	const walker = document.createTreeWalker(content, NodeFilter.SHOW_ELEMENT);
	walker.currentNode = element;
	for (let node = walker.previousNode(); node; node = walker.previousNode()) {
		if (node instanceof Element && /^H[1-6]$/.test(node.nodeName)) return node;
	}
	return null;
}

/** The child of an element that holds a node, if any. */
function childHolding(element: Element, node: Node): Node | null {
	for (const child of element.childNodes) if (child.contains(node)) return child;
	return null;
}

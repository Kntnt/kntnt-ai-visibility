// Paged.js ships no types. These are those of the parts that the Overview's
// print preview uses (src/lib/print-preview.ts), as its sources define them.
declare module 'pagedjs' {
	/** A style sheet: the address of a file, or a text by the address it counts as being at. */
	type StyleSheet = string | Record<string, string>;

	/** Converts style sheets for its pages and adds them to the document's head. */
	export class Polisher {
		constructor(setup?: boolean);
		/** Adds its own base styles to the document. */
		setup(): CSSStyleSheet;
		/** Fetches and converts the style sheets, in order, and adds them to the document. */
		add(...stylesheets: StyleSheet[]): Promise<string>;
		/** Takes away every style it added. */
		destroy(): void;
	}

	/** Lays out content in pages. */
	export class Chunker {
		/** The content laid out, with a `data-ref` on each element, by which a page's copy of it is found. */
		source: DocumentFragment;
		/** Lays the content out in pages, in an element of its own in the one given. */
		flow(content: DocumentFragment, renderTo: Element): Promise<Chunker>;
		/** Takes away the pages. */
		destroy(): void;
	}

	/** Lays out content in pages, styled by style sheets that it converts. */
	export class Previewer {
		constructor(options?: object);
		polisher: Polisher;
		chunker: Chunker;
		/** Makes an instance of every handler registered, for this layout. */
		initializeHandlers(): unknown;
	}

	/**
	 * A handler of the layout, whose methods of the hooks' names Paged.js calls,
	 * such as `afterParsed(content)`, `onOverflow(range, rendered, bounds)` and
	 * `afterOverflowAdded(page)`.
	 */
	export class Handler {
		constructor(chunker: Chunker, polisher: Polisher, caller: unknown);
		chunker: Chunker;
		polisher: Polisher;
	}

	/** Adds handlers to those of every layout to come. */
	export function registerHandlers(
		...handlers: (new (chunker: Chunker, polisher: Polisher, caller: unknown) => Handler)[]
	): void;
}

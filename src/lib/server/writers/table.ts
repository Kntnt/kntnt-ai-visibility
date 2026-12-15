// What a writer turns into a format: a file of the exports, as columns and
// rows. A writer knows nothing of the file it writes, so that every file
// comes in every format alike.

/** A file to write: its columns, and its rows in pages, which are never all held at once. */
export interface Table {
	columns: Column[];
	/** The rows, page after page, each a cell for each column, in their order. They can be read once. */
	pages: AsyncIterable<Cell[][]>;
}

/** A column of a file: its heading, in English, and what its cells hold. */
export interface Column {
	heading: string;
	/** Text; a day, as `YYYY-MM-DD`; or a number. */
	holds: 'text' | 'day' | 'number';
}

/** What a row holds in a column: text or a day as a string, a number, or nothing. */
export type Cell = string | number | null;

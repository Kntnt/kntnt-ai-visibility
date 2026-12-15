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
	/**
	 * Text; a day, as `YYYY-MM-DD`; a time, in UTC as ISO 8601, such as
	 * `2027-01-10T06:05:00.000Z`; a number; or detail, which a format of
	 * records, such as JSON, writes, and a format of a table, such as CSV,
	 * leaves out.
	 */
	holds: 'text' | 'day' | 'time' | 'number' | 'detail';
}

/** What a row holds in a column: text, a day or a time as a string, a number, nothing, or detail. */
export type Cell = string | number | null | Detail;

/** Detail that a row holds in a column of detail, such as an answer's hits: records of plain values. */
export type Detail = Record<string, string | number | boolean | null>[];

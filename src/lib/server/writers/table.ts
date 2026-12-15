// What a writer turns into a format: a file of the exports, as columns and
// rows, with what it holds. A writer knows nothing of the file it writes, so
// that every file comes in every format alike.
import type { Days } from '#lib/days.ts';
import type { ExportFile } from '#lib/exports.ts';
import type { Language } from '#lib/language.ts';
import type { ComparisonKind } from '../metrics.ts';

/** A file to write: what it holds, its title, its columns, and its rows in pages, which are never all held at once. */
export interface Table {
	about: About;
	/** The file's name as a person reads it, in each language, which a format for people, such as Excel, writes in the reader's. */
	title: Record<Language, string>;
	columns: Column[];
	/** The rows, page after page, each a cell for each column, in their order. They can be read once. */
	pages: AsyncIterable<Cell[][]>;
}

/**
 * What a file holds, which the formats that say so write with it: the
 * organisation, the file, the period, the comparison, the filters, and when
 * it was made.
 */
export interface About {
	/** The organisation, with the time zone that its days and times are in. */
	organisation: { slug: string; name: string; timeZone: string };
	file: ExportFile;
	period: Days;
	/** What the file's values are compared with, if they are: none for a file that holds no comparison. */
	comparison: ({ kind: ComparisonKind } & Days) | null;
	/** The filters, each empty or null where there is none and every answer counts. */
	filters: {
		/** The providers whose answers count, by the settings' names. */
		providers: string[];
		/** The groups whose questions' answers count, each by its grouping and name. */
		groups: { grouping: string; group: string }[];
		/** The question whose answers count, by its id, with its text, or none if it has none. */
		question: { id: string; text: string | null } | null;
	};
	madeAt: Date;
}

/** A column of a file: its heading, in English and in each language, and what its cells hold. */
export interface Column {
	/** Its heading in English, which a format for code, such as CSV, writes. */
	heading: string;
	/**
	 * Its heading in each language, which a format for people, such as Excel,
	 * writes in the reader's; none where it is the same in every language, as
	 * a name from the settings is.
	 */
	headings?: Record<Language, string>;
	/**
	 * Text; a day, as `YYYY-MM-DD`; a time, in UTC as ISO 8601, such as
	 * `2027-01-10T06:05:00.000Z`; a number; a rate, a share from 0 to 1, or a
	 * difference of two, from −1 to 1, which a spreadsheet shows as a
	 * percentage; or detail, which a format of
	 * records, such as JSON, writes, and a format of a table, such as CSV,
	 * leaves out.
	 */
	holds: 'text' | 'day' | 'time' | 'number' | 'rate' | 'detail';
}

/** The places of the columns that a format of a table, such as CSV, writes: every one but those of detail. */
export function columnsOfATable(columns: Column[]): number[] {
	return columns.flatMap(({ holds }, place) => (holds === 'detail' ? [] : [place]));
}

/** What a row holds in a column: text, a day or a time as a string, a number, nothing, or detail. */
export type Cell = string | number | null | Detail;

/** Detail that a row holds in a column of detail, such as an answer's hits: records of plain values. */
export type Detail = Record<string, string | number | boolean | null>[];

/**
 * A table that a format can't hold, such as one with more rows than an
 * Excel sheet, refused with a message in the reader's language that says
 * what to choose instead.
 */
export class RefusedTable extends Error {}

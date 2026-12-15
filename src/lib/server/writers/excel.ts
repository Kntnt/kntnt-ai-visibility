import { Readable } from 'node:stream';
import writeExcelFile, { type Cell as ExcelCell, type Row } from 'write-excel-file/node';
import {
	formatAlternatives,
	formatDateRange,
	formatDateTime,
	formatList,
	formatNumber
} from '#lib/format.ts';
import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import {
	columnsOfATable,
	RefusedTable,
	type About,
	type Cell,
	type Column,
	type Table
} from './table.ts';

/** The rows that an Excel sheet holds at most, the headings' among them. */
export const rowsInASheet = 1_048_576;

/** The characters that an Excel cell holds at most, as Excel counts them, in UTF-16 code units. */
export const charactersInACell = 32_767;

/** What ends a text cut short to fit a cell. */
const cutMark = '[…]';

/**
 * The most of the server's memory, in bytes, that making a file may take
 * by the writer's estimate: about 500 MB, so that a server with 2 GB keeps
 * running while a file is made.
 */
export const memoryForAFile = 500 * 2 ** 20;

/**
 * What the writer estimates, in bytes, that each part of a table takes of
 * the server's memory while write-excel-file makes its file, as a whole:
 * each row, each empty cell, each cell with a value, and each character of
 * a text, once the text is cut to fit its cell. They are set by measurement,
 * in `excel-memory.test.ts`, so that a file at the limit, whatever it holds,
 * makes the memory grow by at most about 500 MB.
 */
export const memoryTaken = { row: 700, emptyCell: 50, cell: 700, character: 10 } as const;

/** How each kind of cell is formatted: a rate as a percentage, a day as a date and a time with its seconds. */
const formats: Partial<Record<Column['holds'], string>> = {
	rate: '0.0%',
	day: 'yyyy-mm-dd',
	time: 'yyyy-mm-dd hh:mm:ss'
};

/** How wide a column of each kind is at least, in characters. */
const widths: Record<Column['holds'], number> = {
	text: 24,
	day: 12,
	time: 20,
	number: 10,
	rate: 10,
	detail: 0
};

/**
 * Writes the table as an Excel file, in the reader's language, once it has
 * read all its rows, which the file is made from as a whole.
 *
 * - **The first sheet,** named for the file, holds the table: the headings
 *   in the reader's language, bold and kept in view, and then the rows.
 *   Numbers are stored as numbers, rates formatted as percentages, which a
 *   spreadsheet writes with its language's decimal mark, days as dates,
 *   and times as dates and times in the organisation's time zone, which
 *   the heading names. A text longer than a cell holds is cut, ending with
 *   a mark. A column of detail, which a sheet can't hold, is left out.
 * - **The second sheet** says what the file holds: the organisation, the
 *   file, the period, the comparison, the filters, the time zone, when it
 *   was made, and how many texts were cut.
 *
 * A table is refused with a {@link RefusedTable}, and the rest of its rows
 * are not read, as soon as a row takes it past what the writer allows: past
 * the memory that its file may take by the writer's estimate, by default
 * {@link memoryForAFile}, which only a test changes, or past the rows that a
 * sheet holds, which a page takes it past. Today a table with more rows than
 * a sheet holds would take more of the memory than a file may, so it is the
 * memory that refuses it.
 */
export async function writeExcel(
	table: Table,
	language: Language,
	{ memory = memoryForAFile }: { memory?: number } = {}
): Promise<Readable> {
	const { about, title, columns } = table;
	const locale = { locale: language };
	const written = columnsOfATable(columns);
	const wallClock = wallClockIn(about.organisation.timeZone);
	let cut = 0;
	/** The text, or as much of it as a cell holds, ending with the mark. */
	const fitted = (text: string) => {
		if (text.length <= charactersInACell) return text;
		cut++;
		let kept = text.slice(0, charactersInACell - cutMark.length - 1);
		// A character written with two code units is kept whole or not at all.
		if (/[\uD800-\uDBFF]$/.test(kept)) kept = kept.slice(0, -1);
		return `${kept} ${cutMark}`;
	};
	const cellOf = (holds: Column['holds'], cell: Cell): ExcelCell => {
		if (cell === null) return null;
		if (holds === 'day' && typeof cell === 'string') {
			return { value: new Date(`${cell}T00:00:00Z`), format: formats.day };
		}
		if (holds === 'time' && typeof cell === 'string') {
			return { value: wallClock(new Date(cell)), format: formats.time };
		}
		if (holds === 'rate' && typeof cell === 'number') return { value: cell, format: formats.rate };
		if (typeof cell === 'string') return { value: fitted(cell), type: String };
		if (typeof cell === 'number') return cell;
		return null;
	};

	const headings = written.map((i) => {
		const column = columns[i];
		const heading = column.headings?.[language] ?? column.heading;
		return column.holds === 'time' ? `${heading} (${about.organisation.timeZone})` : heading;
	});
	const rows: Row[] = [headings.map((heading) => bold(heading))];
	let estimate = 0;
	for await (const page of table.pages) {
		if (rows.length + page.length > rowsInASheet) {
			const most = formatNumber(rowsInASheet - 1, language);
			throw new RefusedTable(m.excel_too_many_rows({ rows: most }, locale));
		}
		for (const row of page) {
			const cells = written.map((i) => cellOf(columns[i].holds, row[i]));
			estimate += memoryOfARow(cells);
			if (estimate > memory) throw new RefusedTable(m.excel_too_large({}, locale));
			rows.push(cells);
		}
	}

	const bytes = await writeExcelFile([
		{
			sheet: title[language],
			data: rows,
			columns: written.map((i, place) => ({
				width: Math.min(60, Math.max(widths[columns[i].holds], headings[place].length + 2))
			})),
			stickyRowsCount: 1
		},
		{
			sheet: m.excel_about({}, locale),
			data: aboutRows(about, title[language], cut, language).map(([label, value]) => [
				bold(label),
				{ value, type: String, wrap: true }
			]),
			columns: [{ width: 20 }, { width: 80 }]
		}
	]).toBuffer();
	return Readable.from([bytes]);
}

/** What a row of the cells takes of the server's memory while the file is made, by the writer's estimate, in bytes. */
function memoryOfARow(cells: ExcelCell[]): number {
	let memory = memoryTaken.row;
	for (const cell of cells) {
		if (cell === null) {
			memory += memoryTaken.emptyCell;
			continue;
		}
		memory += memoryTaken.cell;
		if (typeof cell === 'object' && 'value' in cell && typeof cell.value === 'string') {
			memory += cell.value.length * memoryTaken.character;
		}
	}
	return memory;
}

/** A cell of the text in bold, as a heading or a label is. */
const bold = (text: string): ExcelCell => ({ value: text, type: String, fontWeight: 'bold' });

/** What the file holds, in the language, as labels and values, with its title and how many texts were cut. */
function aboutRows(
	about: About,
	title: string,
	cut: number,
	language: Language
): [string, string][] {
	const locale = { locale: language };
	const { organisation, period, comparison, filters } = about;
	const range = ({ first, last }: { first: string; last: string }) =>
		formatDateRange(first, last, language);
	const all = m.excel_all({}, locale);
	const groupings = Map.groupBy(filters.groups, ({ grouping }) => grouping);
	return [
		[m.excel_organisation({}, locale), organisation.name],
		[m.excel_file({}, locale), title],
		[m.excel_period({}, locale), range(period)],
		[
			m.excel_comparison({}, locale),
			comparison === null
				? m.excel_comparison_none({}, locale)
				: comparison.kind === 'year'
					? m.excel_comparison_year({ days: range(comparison) }, locale)
					: m.excel_comparison_previous({ days: range(comparison) }, locale)
		],
		[
			m.excel_providers({}, locale),
			filters.providers.length === 0 ? all : formatList(filters.providers, language)
		],
		[
			m.excel_groups({}, locale),
			groupings.size === 0
				? all
				: [...groupings]
						.map(([grouping, groups]) =>
							m.excel_group(
								{
									grouping,
									groups: formatAlternatives(
										groups.map((g) => g.group),
										language
									)
								},
								locale
							)
						)
						.join('; ')
		],
		[
			m.excel_questions({}, locale),
			filters.question === null ? all : (filters.question.text ?? filters.question.id)
		],
		[m.excel_time_zone({}, locale), organisation.timeZone],
		[m.excel_made({}, locale), formatDateTime(about.madeAt, organisation.timeZone, language)],
		[
			m.excel_cut({}, locale),
			cut === 0
				? m.excel_cut_none({}, locale)
				: m.excel_cut_count(
						{
							count: formatNumber(cut, language),
							limit: formatNumber(charactersInACell, language),
							mark: cutMark
						},
						locale
					)
		]
	];
}

/**
 * A function that gives an instant's day and time in the time zone, as a
 * date whose time in UTC is that day and time: a spreadsheet's date has no
 * time zone, and the writer turns a date into one by its time in UTC.
 */
function wallClockIn(timeZone: string): (instant: Date) => Date {
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone,
		year: 'numeric',
		month: 'numeric',
		day: 'numeric',
		hour: 'numeric',
		minute: 'numeric',
		second: 'numeric',
		hourCycle: 'h23'
	});
	return (instant) => {
		const part = Object.fromEntries(
			parts.formatToParts(instant).map(({ type, value }) => [type, Number(value)])
		);
		return new Date(
			Date.UTC(
				part.year,
				part.month - 1,
				part.day,
				part.hour,
				part.minute,
				part.second,
				instant.getUTCMilliseconds()
			)
		);
	};
}

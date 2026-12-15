import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import type { Detail } from '#lib/server/writers/table.ts';
import { readWorkbook } from '../excel.ts';

// Downloads from the Overview's Download menu, for the browser tests, and
// readers of what the files hold in each format.

/** A file downloaded: the name the server gave it, and its bytes. */
export interface Downloaded {
	name: string;
	bytes: Buffer;
}

/**
 * Downloads a file from the Overview's Download menu, in either language:
 * opens the menu, and chooses the format in the file's group of it, both
 * by name, such as `/^(Daily counts|Antal per dag)$/` and `'CSV'`.
 */
export async function downloadFrom(
	page: Page,
	file: string | RegExp,
	format: string | RegExp
): Promise<Downloaded> {
	await page.getByRole('button', { name: /^(Download|Ladda ner)$/ }).click();
	const item = page
		.getByRole('menu')
		.getByRole('group', { name: file })
		.getByRole('menuitem', { name: format });
	const [download] = await Promise.all([page.waitForEvent('download'), item.click()]);
	return { name: download.suggestedFilename(), bytes: await readFile(await download.path()) };
}

/**
 * The records of a CSV file by RFC 4180, each a list of its fields: a field
 * in quotation marks may hold commas, line breaks and doubled quotation
 * marks. It reads the lines ended with CRLF that the tool writes, and
 * refuses any other.
 */
export function readCsv(text: string): string[][] {
	const records: string[][] = [];
	let record: string[] = [];
	let i = 0;
	while (i < text.length) {
		let field = '';
		if (text[i] === '"') {
			i++;
			for (;;) {
				const quote = text.indexOf('"', i);
				if (quote === -1) throw new Error('A field in quotation marks has no end.');
				field += text.slice(i, quote);
				i = quote + 1;
				if (text[i] !== '"') break;
				field += '"';
				i++;
			}
		} else {
			const end = text.slice(i).search(/[,\r\n"]/);
			field = end === -1 ? text.slice(i) : text.slice(i, i + end);
			i += field.length;
		}
		record.push(field);
		if (text[i] === ',') {
			i++;
		} else if (text.startsWith('\r\n', i)) {
			records.push(record);
			record = [];
			i += 2;
		} else {
			throw new Error(`A field ends with ${JSON.stringify(text[i])} at ${i}, not a comma or CRLF.`);
		}
	}
	if (record.length > 0) throw new Error('The last line has no CRLF.');
	return records;
}

/**
 * What an Excel file holds: the names of its sheets, the rows of its first,
 * the headings first, each cell as CSV writes it, and the rows of its
 * second, each a label and its value. A day is written `YYYY-MM-DD`, a
 * number as JavaScript writes it, and nothing as an empty field; a time,
 * in the column whose heading names a time zone, as `YYYY-MM-DD HH:MM:SS`
 * in that time zone, as the sheet holds it.
 */
export async function readExcel(
	bytes: Buffer
): Promise<{ sheets: string[]; records: string[][]; about: string[][] }> {
	const [table, about] = await readWorkbook(bytes);
	const headings = table.data[0].map(String);
	const records = table.data.map((row) =>
		row.map((cell, i) => {
			if (cell === null) return '';
			if (!(cell instanceof Date)) return String(cell);
			const written = cell.toISOString();
			return headings[i].endsWith(')')
				? `${written.slice(0, 10)} ${written.slice(11, 19)}`
				: written.slice(0, 10);
		})
	);
	return {
		sheets: [table.sheet, about.sheet],
		records,
		about: about.data.map((row) => row.map(String))
	};
}

/** What a JSON file of the exports holds: what it says at its top, and its rows. */
export interface ReadJson {
	head: Record<string, unknown> & { columns: { name: string; holds: string }[] };
	/** The rows, each as the file holds it, keyed by its columns' names. */
	rows: Record<string, string | number | null | Detail>[];
	/** The rows, the headings first, each cell of a column of a value as CSV writes it. */
	records: string[][];
}

/** Reads a JSON file of the exports. */
export function readJson(bytes: Buffer): ReadJson {
	const { rows, ...head } = JSON.parse(bytes.toString('utf8')) as ReadJson['head'] & {
		rows: ReadJson['rows'];
	};
	const values = head.columns.filter((c) => c.holds !== 'detail').map((c) => c.name);
	const records = [
		values,
		...rows.map((row) =>
			values.map((name) => {
				const value = row[name] as string | number | null;
				return value === null ? '' : String(value);
			})
		)
	];
	return { head, rows, records };
}

/** An instant, as ISO 8601 in UTC, as its day and time in the time zone, `YYYY-MM-DD HH:MM:SS`. */
export function timeIn(timeZone: string, instant: string): string {
	return new Date(instant).toLocaleString('sv-SE', { timeZone });
}

import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';

// Downloads from the Overview's Download menu, for the browser tests, and a
// reader of what the CSV files hold.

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

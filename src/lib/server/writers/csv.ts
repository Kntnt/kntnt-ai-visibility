import { Readable, pipeline } from 'node:stream';
import { stringify } from 'csv-stringify';
import type { Cell, Table } from './table.ts';

/**
 * Writes the table as CSV by RFC 4180, as a stream: a header row and then
 * the rows, page after page, comma-separated, each line ended with CRLF, in
 * UTF-8 without a byte order mark. A field that holds a comma, a quotation
 * mark or a line break is put in quotation marks, each of its quotation
 * marks doubled. Text, days as `YYYY-MM-DD` and times in UTC are written as
 * they are, numbers with a point for decimals and without thousands
 * separators, and nothing as an empty field. A column of detail, which a
 * table can't hold, is left out. The rows are read as the stream is, so
 * that they are never all held at once.
 */
export function writeCsv(table: Table): Readable {
	const csv = stringify({
		record_delimiter: '\r\n',
		// A lone line feed or carriage return breaks a line too.
		quoted_match: /[\r\n]/
	});
	const written = table.columns.flatMap(({ holds }, i) => (holds === 'detail' ? [] : [i]));
	async function* records(): AsyncGenerator<Cell[]> {
		yield written.map((i) => table.columns[i].heading);
		for await (const page of table.pages) yield* page.map((row) => written.map((i) => row[i]));
	}
	// An error in the rows ends the stream with it, and a stream ended early stops reading them.
	pipeline(Readable.from(records()), csv, () => {});
	return csv;
}

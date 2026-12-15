import { Readable } from 'node:stream';
import type { Cell, Table } from './table.ts';

/** The version of the JSON format, which a change that a reader must know of raises. */
export const jsonVersion = 1;

/**
 * Writes the table as one JSON document, as a stream, in UTF-8, with keys in
 * English. At its top it says what the file holds: the format's version, the
 * organisation, the file, the period, the comparison, the filters and when
 * it was made, as ISO 8601 in UTC; then the columns, each by its name and
 * what it holds. The rows follow, each on a line of its own, as a record
 * keyed by the columns' names: their headings in English, a heading that an
 * earlier column already has followed by its place among those that have
 * it, such as `text (2)`, so that no value is lost. Text, days and times are
 * written as they are, numbers as numbers, nothing as null, and detail as it
 * is. The rows are read as the stream is, so that they are never all held
 * at once.
 */
export function writeJson(table: Table): Readable {
	const { about, columns } = table;
	const names = uniqueNames(columns.map((c) => c.heading));
	const head = {
		version: jsonVersion,
		...about,
		madeAt: about.madeAt.toISOString(),
		columns: columns.map(({ holds }, i) => ({ name: names[i], holds }))
	};
	const record = (row: Cell[]) =>
		JSON.stringify(Object.fromEntries(names.map((n, i) => [n, row[i]])));
	async function* parts(): AsyncGenerator<string> {
		// The head without its closing brace, which the rows' end gives.
		yield `${JSON.stringify(head).slice(0, -1)},"rows":[`;
		let first = true;
		for await (const page of table.pages) {
			if (page.length === 0) continue;
			yield page.map((row, i) => `${first && i === 0 ? '' : ','}\n${record(row)}`).join('');
			first = false;
		}
		yield '\n]}\n';
	}
	// An error in the rows ends the stream with it, and a stream ended early stops reading them.
	return Readable.from(parts(), { objectMode: false });
}

/** The headings, each that an earlier one already has followed by its place among those that have it. */
function uniqueNames(headings: string[]): string[] {
	const taken = new Set<string>();
	return headings.map((heading) => {
		let name = heading;
		for (let place = 2; taken.has(name); place++) name = `${heading} (${place})`;
		taken.add(name);
		return name;
	});
}

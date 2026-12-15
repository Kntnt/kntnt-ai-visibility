import { buffer } from 'node:stream/consumers';
import { describe, expect, it } from 'vitest';
import { writeCsv } from './csv.ts';
import type { Cell, Column, Table } from './table.ts';

// The CSV writer, by RFC 4180: comma-separated, CRLF line endings, UTF-8, a
// header row, and a field in quotation marks where it holds a comma, a
// quotation mark or a line break.

/** A table of these columns, with these pages of rows. */
function tableOf(columns: Column[], ...pages: Cell[][][]): Table {
	return { columns, pages: inPages(pages) };
}

/** The pages, each read as from a database, one at a time. */
async function* inPages(pages: (Cell[][] | Error)[]): AsyncGenerator<Cell[][]> {
	for (const page of pages) {
		await Promise.resolve();
		if (page instanceof Error) throw page;
		yield page;
	}
}

/** What the writer writes of the table, as bytes. */
const written = (table: Table) => buffer(writeCsv(table));

const text: Column = { heading: 'text', holds: 'text' };

describe('the CSV writer', () => {
	it('writes the headings and then the rows, page after page, each line ended with CRLF, in UTF-8 without a byte order mark', async () => {
		const table = tableOf(
			[{ heading: 'day', holds: 'day' }, text, { heading: 'answers', holds: 'number' }],
			[
				['2027-01-10', 'Café', 3],
				['2027-01-11', 'Smörgåsbord', 0]
			],
			[],
			[['2027-01-12', 'Ψ', 12]]
		);

		const bytes = await written(table);

		expect(bytes).toEqual(
			Buffer.from(
				'day,text,answers\r\n2027-01-10,Café,3\r\n2027-01-11,Smörgåsbord,0\r\n2027-01-12,Ψ,12\r\n',
				'utf8'
			)
		);
	});

	it('writes only the headings of a table with no rows', async () => {
		const bytes = await written(tableOf([text, { heading: 'answers', holds: 'number' }]));

		expect(bytes.toString('utf8')).toBe('text,answers\r\n');
	});

	const fields: [string, Cell, string][] = [
		['plain text as it is', 'Example Ltd', 'Example Ltd'],
		['spaces as they are', '  Example Ltd ', '  Example Ltd '],
		['text with a comma in quotation marks', 'Leeds, York', '"Leeds, York"'],
		[
			'text with quotation marks in quotation marks, each doubled',
			'The "best" firm',
			'"The ""best"" firm"'
		],
		['a lone quotation mark in quotation marks, doubled', '"', '""""'],
		['text with CRLF in quotation marks', 'One\r\nTwo', '"One\r\nTwo"'],
		['text with a line feed in quotation marks', 'One\nTwo', '"One\nTwo"'],
		['text with a carriage return in quotation marks', 'One\rTwo', '"One\rTwo"'],
		[
			'text with a comma, quotation marks and a line break in one pair of quotation marks',
			'Say "hi",\nthen go',
			'"Say ""hi"",\nthen go"'
		],
		['empty text as nothing', '', ''],
		['nothing as nothing', null, ''],
		['a whole number without thousands separators', 1234567, '1234567'],
		['zero', 0, '0'],
		['a negative number with a minus sign', -12, '-12'],
		['a decimal with a point', 0.125, '0.125'],
		['a day as it is', '2027-01-10', '2027-01-10']
	];

	for (const [what, cell, field] of fields) {
		it(`writes ${what}`, async () => {
			const bytes = await written(tableOf([text, text], [[cell, 'next']]));

			expect(bytes.toString('utf8')).toBe(`text,text\r\n${field},next\r\n`);
		});
	}

	it('writes a time as it is, in UTC', async () => {
		const bytes = await written(
			tableOf([{ heading: 'time', holds: 'time' }], [['2027-01-10T06:05:00.000Z']])
		);

		expect(bytes.toString('utf8')).toBe('time\r\n2027-01-10T06:05:00.000Z\r\n');
	});

	it('leaves out the columns of detail, headings and all', async () => {
		const hits = { heading: 'hits', holds: 'detail' } as const;
		const table = tableOf(
			[hits, text, hits, { heading: 'answers', holds: 'number' }, hits],
			[
				[[{ kind: 'mention', nameVariant: 'Example Ltd' }], 'Example Ltd.', [], 1, []],
				[[], 'Nobody.', [{ kind: 'citation', address: 'https://example.com/' }], 0, []]
			]
		);

		const bytes = await written(table);

		expect(bytes.toString('utf8')).toBe('text,answers\r\nExample Ltd.,1\r\nNobody.,0\r\n');
	});

	it('writes a heading as it writes text', async () => {
		const bytes = await written(
			tableOf([
				{ heading: 'Area, "where"', holds: 'text' },
				{ heading: 'Place', holds: 'text' }
			])
		);

		expect(bytes.toString('utf8')).toBe('"Area, ""where""",Place\r\n');
	});

	it('ends with the error of rows that can’t be read, rather than as a whole file', async () => {
		const table: Table = {
			columns: [text],
			pages: inPages([[['first']], new Error('The database went away.')])
		};

		await expect(written(table)).rejects.toThrow('The database went away.');
	});
});

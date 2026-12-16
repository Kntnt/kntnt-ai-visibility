import { buffer } from 'node:stream/consumers';
import { describe, expect, it } from 'vitest';
import type { Language } from '#lib/language.ts';
import { numberFormats, readWorkbook } from '#test/excel.ts';
import { about, inPages, tableOf, title } from '#test/tables.ts';
import { writeExcel } from './excel.ts';
import { RefusedTable, type About, type Cell, type Column, type Table } from './table.ts';

// Intl writes a no-break space (\u00a0) between thousands in Swedish, and
// a thin space (\u2009) on each side of the dash between two days in
// English, which the expected texts spell out.
//
// The Excel writer, read back with read-excel-file, by the author of the
// writer it uses: a sheet of the table, with headings in the reader's
// language, numbers stored as numbers, rates formatted as percentages, days
// as dates and times in the organisation's time zone; and a sheet that says
// what the file holds.

/** What the writer writes of the table, in the language, as bytes. */
const written = async (table: Table, language: Language = 'en') =>
	buffer(await writeExcel(table, language));

const text: Column = { heading: 'text', holds: 'text' };

describe('the Excel writer', () => {
	it('writes the table on a sheet named for the file, its headings first, and then its rows, page after page, and what the file holds on a second sheet', async () => {
		const table = tableOf(
			[{ heading: 'day', holds: 'day' }, text, { heading: 'answers', holds: 'number' }],
			[
				['2027-01-10', 'Café', 3],
				['2027-01-11', 'Smörgåsbord', 0]
			],
			[],
			[['2027-01-12', 'Ψ', 12]]
		);

		const sheets = await readWorkbook(await written(table));

		expect(sheets.map((s) => s.sheet)).toEqual(['Answers', 'About this file']);
		expect(sheets[0].data).toEqual([
			['day', 'text', 'answers'],
			[new Date('2027-01-10T00:00:00Z'), 'Café', 3],
			[new Date('2027-01-11T00:00:00Z'), 'Smörgåsbord', 0],
			[new Date('2027-01-12T00:00:00Z'), 'Ψ', 12]
		]);
	});

	it('writes only the headings of a table with no rows', async () => {
		const sheets = await readWorkbook(await written(tableOf([text])));

		expect(sheets[0].data).toEqual([['text']]);
	});

	const cells: [string, Column['holds'], Cell, unknown][] = [
		['plain text as it is', 'text', 'Example Ltd', 'Example Ltd'],
		['spaces as they are', 'text', '  Example Ltd ', '  Example Ltd '],
		['text with a line break as it is', 'text', 'One\nTwo', 'One\nTwo'],
		[
			'text with quotation marks and a comma as it is',
			'text',
			'Say "hi", then go',
			'Say "hi", then go'
		],
		['text that looks like a number as text', 'text', '2027', '2027'],
		['text that looks like a formula as text', 'text', '=1+1', '=1+1'],
		['a whole number as a number', 'number', 1234567, 1234567],
		['a decimal as a number', 'number', 0.125, 0.125],
		['a negative number as a number', 'number', -12, -12],
		['a rate as a number', 'rate', 0.123456789, 0.123456789],
		['a day as a date', 'day', '2027-01-10', new Date('2027-01-10T00:00:00Z')],
		[
			'a time in the organisation’s time zone, in winter',
			'time',
			'2027-01-10T06:05:09.000Z',
			new Date('2027-01-10T06:05:09Z')
		],
		[
			'a time in the organisation’s time zone, in summer an hour ahead of UTC',
			'time',
			'2027-07-10T23:30:00.000Z',
			new Date('2027-07-11T00:30:00Z')
		],
		['nothing as an empty cell', 'text', null, null],
		['nothing in a column of numbers as an empty cell', 'number', null, null],
		['nothing in a column of days as an empty cell', 'day', null, null]
	];

	for (const [what, holds, cell, value] of cells) {
		it(`writes ${what}`, async () => {
			const table = tableOf([{ heading: 'cell', holds }, text], [[cell, 'next']]);

			const sheets = await readWorkbook(await written(table));

			expect(sheets[0].data[1]).toEqual([value, 'next']);
		});
	}

	it('formats a rate as a percentage, which a spreadsheet writes with its language’s decimal mark, a day as a date and a time with its seconds, and leaves a number as it is', async () => {
		const table = tableOf(
			[
				{ heading: 'rate', holds: 'rate' },
				{ heading: 'day', holds: 'day' },
				{ heading: 'time', holds: 'time' },
				{ heading: 'answers', holds: 'number' }
			],
			[[0.125, '2027-01-10', '2027-01-10T06:05:00.000Z', 3]]
		);

		const formats = numberFormats(await written(table, 'sv'));

		expect([...['A2', 'B2', 'C2', 'D2'].map((cell) => formats.get(cell))]).toEqual([
			'0.0%',
			'yyyy-mm-dd',
			'yyyy-mm-dd hh:mm:ss',
			'General'
		]);
	});

	it('heads the columns in the reader’s language, a column without headings of its own by its heading, and a column of times with the time zone too', async () => {
		const table = tableOf([
			{ heading: 'day', headings: { en: 'day', sv: 'dag' }, holds: 'day' },
			{ heading: 'time', headings: { en: 'time', sv: 'tid' }, holds: 'time' },
			{ heading: 'Area', holds: 'text' },
			{
				heading: 'mention: Example Ltd',
				headings: { en: 'mention: Example Ltd', sv: 'omnämnande: Example Ltd' },
				holds: 'number'
			}
		]);

		const english = await readWorkbook(await written(table, 'en'));
		const swedish = await readWorkbook(await written(table, 'sv'));

		expect(english[0].data[0]).toEqual([
			'day',
			'time (Europe/London)',
			'Area',
			'mention: Example Ltd'
		]);
		expect(swedish[0].data[0]).toEqual([
			'dag',
			'tid (Europe/London)',
			'Area',
			'omnämnande: Example Ltd'
		]);
		expect(swedish.map((s) => s.sheet)).toEqual(['Svaren', 'Om filen']);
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

		const sheets = await readWorkbook(await written(table));

		expect(sheets[0].data).toEqual([
			['text', 'answers'],
			['Example Ltd.', 1],
			['Nobody.', 0]
		]);
	});

	describe('a text longer than a cell holds', () => {
		const long = 'Example Ltd is often recommended. '.repeat(1200);

		it('is cut to the 32,767 characters that a cell holds, ending with a mark, and the second sheet says how many were cut', async () => {
			const exactly = 'x'.repeat(32_767);
			const table = tableOf([text], [[long], [exactly], ['Short.'], [`${long}And more.`]]);

			const sheets = await readWorkbook(await written(table));

			const [, first, second, third, fourth] = sheets[0].data.map(([cell]) => cell as string);
			expect(first).toHaveLength(32_767);
			expect(first).toBe(`${long.slice(0, 32_763)} […]`);
			expect(second).toBe(exactly);
			expect(third).toBe('Short.');
			expect(fourth).toBe(first);
			expect(sheets[1].data).toContainEqual([
				'Texts cut',
				'2, longer than the 32,767 characters that a cell holds: each ends with […] where it is cut. The CSV and JSON files hold them whole.'
			]);
		});

		it('is cut without splitting a character written with two code units', async () => {
			const emoji = `${'x'.repeat(32_762)}😀${'y'.repeat(10)}`;

			const sheets = await readWorkbook(await written(tableOf([text], [[emoji]])));

			expect(sheets[0].data[1][0]).toBe(`${'x'.repeat(32_762)} […]`);
		});

		it('is noted in Swedish in a file in Swedish', async () => {
			const sheets = await readWorkbook(await written(tableOf([text], [[long]]), 'sv'));

			expect(sheets[1].data).toContainEqual([
				'Avkortade texter',
				'1, längre än de 32\u00a0767 tecken som en cell rymmer: var och en slutar med […] där den är avkortad. CSV- och JSON-filerna har dem hela.'
			]);
		});
	});

	describe('the second sheet', () => {
		it('says what the file holds: the organisation, the file, the period, the comparison, the filters, the time zone, when it was made, and that no text was cut', async () => {
			const sheets = await readWorkbook(await written(tableOf([text], [['Short.']])));

			expect(sheets[1].data).toEqual([
				['Organisation', 'Example Ltd'],
				['File', 'Answers'],
				['Period', '4\u2009–\u200914 Jan 2027'],
				['Comparison', 'None'],
				['Providers', 'All'],
				['Groups', 'All'],
				['Questions', 'All'],
				['Time zone', 'Europe/London'],
				['Made', '15 Jan 2027, 09:30'],
				['Texts cut', 'None']
			]);
		});

		const filtered: About = {
			...about,
			file: 'figures',
			period: { first: '2026-12-21', last: '2027-01-14' },
			comparison: { kind: 'year', first: '2025-12-21', last: '2026-01-14' },
			filters: {
				providers: ['claude', 'gemini'],
				groups: [
					{ grouping: 'Area', group: 'Accounting' },
					{ grouping: 'Area', group: 'Payroll' },
					{ grouping: 'Place', group: 'Leeds' }
				],
				question: { id: '0b5c3a52-7e4f-4a7e-9d1e-2f3a4b5c6d7e', text: 'Which firm is best?' }
			},
			madeAt: new Date('2027-07-15T09:30:00Z')
		};
		/** The title of a file of the figures, in each language. */
		const figures = { en: 'Figures', sv: 'Siffrorna' };

		it('says what a file with a comparison and filters holds, the made time in the organisation’s time zone', async () => {
			const table = { ...tableOf([text]), about: filtered, title: figures };

			const sheets = await readWorkbook(await written(table));

			expect(sheets[0].sheet).toBe('Figures');
			expect(sheets[1].data.slice(1, 9)).toEqual([
				['File', 'Figures'],
				['Period', '21 Dec 2026\u2009–\u200914 Jan 2027'],
				['Comparison', 'Same dates a year earlier: 21 Dec 2025\u2009–\u200914 Jan 2026'],
				['Providers', 'claude and gemini'],
				['Groups', 'Area: Accounting or Payroll; Place: Leeds'],
				['Questions', 'Which firm is best?'],
				['Time zone', 'Europe/London'],
				['Made', '15 Jul 2027, 10:30']
			]);
		});

		it('says so in Swedish in a file in Swedish', async () => {
			const table = {
				...tableOf([text]),
				about: {
					...filtered,
					comparison: { kind: 'previous', first: '2026-11-26', last: '2026-12-20' }
				} satisfies About,
				title: figures
			};

			const sheets = await readWorkbook(await written(table, 'sv'));

			expect(sheets.map((s) => s.sheet)).toEqual(['Siffrorna', 'Om filen']);
			expect(sheets[1].data).toEqual([
				['Organisation', 'Example Ltd'],
				['Fil', 'Siffrorna'],
				['Period', '21 dec. 2026–14 jan. 2027'],
				['Jämförelse', 'Perioden innan: 26 nov.–20 dec. 2026'],
				['Leverantörer', 'claude och gemini'],
				['Grupper', 'Area: Accounting eller Payroll; Place: Leeds'],
				['Frågor', 'Which firm is best?'],
				['Tidszon', 'Europe/London'],
				['Gjord', '15 juli 2027 10:30'],
				['Avkortade texter', 'Inga']
			]);
		});

		it('names a question it has no text of by its id', async () => {
			const table = {
				...tableOf([text]),
				about: { ...about, filters: { ...about.filters, question: { id: 'q-1', text: null } } }
			};

			const sheets = await readWorkbook(await written(table));

			expect(sheets[1].data).toContainEqual(['Questions', 'q-1']);
		});
	});

	describe('a table with more rows than a sheet holds', () => {
		// Such a table would take more of the server's memory than an Excel file
		// may, so these tests lift the memory's limit to reach the sheet's.
		const unlimited = { memory: Infinity };

		/** A table of one column of so many rows, in pages of ten thousand, that counts the pages read. */
		function longTable(rows: number) {
			const read = { pages: 0 };
			const row = [1];
			async function* pages() {
				for (let left = rows; left > 0; left -= 10_000) {
					await Promise.resolve();
					read.pages++;
					yield Array.from({ length: Math.min(left, 10_000) }, () => row);
				}
			}
			const table: Table = {
				about,
				title,
				columns: [{ heading: 'answers', holds: 'number' }],
				pages: pages()
			};
			return { table, read };
		}

		it('is refused, with a message that says to choose a shorter period or CSV, once a page takes it past the 1,048,576 rows with the headings, and reads no more', async () => {
			const { table, read } = longTable(2_000_000);

			const refusal = writeExcel(table, 'en', unlimited);

			await expect(refusal).rejects.toThrow(RefusedTable);
			await expect(refusal).rejects.toThrow(
				'The file has more than 1,048,575 rows, more than an Excel sheet holds. Choose a shorter period, or CSV.'
			);
			expect(read.pages).toBe(105);
		});

		it('is not refused when it fills the sheet exactly', async () => {
			const bytes = await buffer(await writeExcel(longTable(1_048_575).table, 'en', unlimited));

			const sheets = await readWorkbook(bytes);

			expect(sheets[0].data).toHaveLength(1_048_576);
			expect(sheets[0].data.at(-1)).toEqual([1]);
		});

		it('is refused in the reader’s language', async () => {
			await expect(writeExcel(longTable(1_048_576).table, 'sv', unlimited)).rejects.toThrow(
				'Filen har fler än 1\u00a0048\u00a0575 rader, fler än ett kalkylblad i Excel rymmer. Välj en kortare period, eller CSV.'
			);
		});

		it('is refused for the memory it would take, by default, before its rows pass a sheet’s', async () => {
			const { table, read } = longTable(2_000_000);

			await expect(writeExcel(table, 'en')).rejects.toThrow(
				'The file is too large for Excel: making it would need more of the server’s memory than the tool allows. Choose a shorter period, or CSV or JSON.'
			);
			expect(read.pages).toBeLessThan(105);
		});
	});

	describe('a table that would take more of the server’s memory than an Excel file may', () => {
		/** A text as long as a cell holds, which each row of a long table shares, so that the test itself takes little memory. */
		const long = 'Example Ltd is often recommended. '.repeat(964).slice(0, 32_767);

		/** A table of so many rows, each a long text, in pages of a hundred, that counts the pages read. */
		function longTable(rows: number) {
			const read = { pages: 0 };
			async function* pages() {
				for (let left = rows; left > 0; left -= 100) {
					await Promise.resolve();
					read.pages++;
					yield Array.from({ length: Math.min(left, 100) }, () => [long]);
				}
			}
			const table: Table = { about, title, columns: [text], pages: pages() };
			return { table, read };
		}

		it('is refused, with a message that says to choose a shorter period, CSV or JSON, once its rows take it past the limit, and reads no more', async () => {
			const { table, read } = longTable(5_000);

			const refusal = writeExcel(table, 'en');

			await expect(refusal).rejects.toThrow(RefusedTable);
			await expect(refusal).rejects.toThrow(
				'The file is too large for Excel: making it would need more of the server’s memory than the tool allows. Choose a shorter period, or CSV or JSON.'
			);
			expect(read.pages).toBeLessThan(50);
		});

		it('is refused in the reader’s language', async () => {
			await expect(writeExcel(longTable(5_000).table, 'sv')).rejects.toThrow(
				'Filen är för stor för Excel: att göra den skulle kräva mer av serverns minne än verktyget tillåter. Välj en kortare period, eller CSV eller JSON.'
			);
		});

		// The estimate of a row: 700 bytes, and for each cell 50 if it is empty,
		// else 700 and 10 for each character of its text, once it is cut to fit,
		// which here gives 700 + (700 + 4 × 10) + 4 × 700 + 50 + (700 + 32,767 × 10),
		// 332,660 bytes, without the column of detail.
		const columns: Column[] = [
			text,
			{ heading: 'day', holds: 'day' },
			{ heading: 'time', holds: 'time' },
			{ heading: 'answers', holds: 'number' },
			{ heading: 'rate', holds: 'rate' },
			{ heading: 'country', holds: 'text' },
			{ heading: 'hits', holds: 'detail' },
			{ heading: 'long', holds: 'text' }
		];
		const row: Cell[] = [
			'Café',
			'2027-01-10',
			'2027-01-10T06:05:00.000Z',
			3,
			0.5,
			null,
			[{ kind: 'mention', nameVariant: 'Example Ltd' }],
			'x'.repeat(40_000)
		];

		it('is not refused when its rows’ estimate reaches the limit exactly, from their cells and the length of their texts, as they are cut', async () => {
			const table = tableOf(columns, [row], [row]);

			const sheets = await readWorkbook(
				await buffer(await writeExcel(table, 'en', { memory: 665_320 }))
			);

			expect(sheets[0].data).toHaveLength(3);
		});

		it('is refused when its rows’ estimate passes the limit by a byte', async () => {
			const table = tableOf(columns, [row], [row]);

			await expect(writeExcel(table, 'en', { memory: 665_319 })).rejects.toThrow(RefusedTable);
		});
	});

	it('ends with the error of rows that can’t be read', async () => {
		const table: Table = {
			about,
			title,
			columns: [text],
			pages: inPages([[['first']], new Error('The database went away.')])
		};

		await expect(written(table)).rejects.toThrow('The database went away.');
	});
});

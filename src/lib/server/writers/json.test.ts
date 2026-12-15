import { buffer } from 'node:stream/consumers';
import { describe, expect, it } from 'vitest';
import { about, tableOf } from '#test/tables.ts';
import { writeJson } from './json.ts';
import type { Column, Detail, Table } from './table.ts';

// The JSON writer: one document, with keys in English, that says at its top
// what it holds, and then gives the rows, each a record keyed by its
// columns' headings.

/** What the writer writes of the table, as bytes. */
const written = (table: Table) => buffer(writeJson(table));

/** What the writer writes of the table, read as JSON. */
const read = async (table: Table): Promise<unknown> =>
	JSON.parse((await written(table)).toString('utf8'));

const text: Column = { heading: 'text', holds: 'text' };
const answers: Column = { heading: 'answers', holds: 'number' };

describe('the JSON writer', () => {
	it('says at its top what the file holds, with the format’s version and the columns, and then gives the rows, page after page, each keyed by its columns’ headings', async () => {
		const table = tableOf(
			[{ heading: 'day', holds: 'day' }, text, answers, { heading: 'rate', holds: 'rate' }],
			[
				['2027-01-10', 'Café', 3, 0.125],
				['2027-01-11', 'Smörgåsbord', 0, null]
			],
			[],
			[['2027-01-12', null, 12, 1]]
		);

		expect(await read(table)).toEqual({
			version: 1,
			organisation: { slug: 'example', name: 'Example Ltd', timeZone: 'Europe/London' },
			file: 'answers',
			period: { first: '2027-01-04', last: '2027-01-14' },
			comparison: null,
			filters: { providers: [], groups: [], question: null },
			madeAt: '2027-01-15T09:30:00.000Z',
			columns: [
				{ name: 'day', holds: 'day' },
				{ name: 'text', holds: 'text' },
				{ name: 'answers', holds: 'number' },
				{ name: 'rate', holds: 'rate' }
			],
			rows: [
				{ day: '2027-01-10', text: 'Café', answers: 3, rate: 0.125 },
				{ day: '2027-01-11', text: 'Smörgåsbord', answers: 0, rate: null },
				{ day: '2027-01-12', text: null, answers: 12, rate: 1 }
			]
		});
	});

	it('says what a file with a comparison and filters holds', async () => {
		const table: Table = {
			...tableOf([text]),
			about: {
				...about,
				file: 'figures',
				comparison: { kind: 'year', first: '2026-01-04', last: '2026-01-14' },
				filters: {
					providers: ['claude', 'gemini'],
					groups: [
						{ grouping: 'Area', group: 'Payroll' },
						{ grouping: 'Place', group: 'Leeds' }
					],
					question: { id: '0b5c3a52-7e4f-4a7e-9d1e-2f3a4b5c6d7e', text: 'Which firm is best?' }
				}
			}
		};

		expect(await read(table)).toMatchObject({
			file: 'figures',
			comparison: { kind: 'year', first: '2026-01-04', last: '2026-01-14' },
			filters: {
				providers: ['claude', 'gemini'],
				groups: [
					{ grouping: 'Area', group: 'Payroll' },
					{ grouping: 'Place', group: 'Leeds' }
				],
				question: { id: '0b5c3a52-7e4f-4a7e-9d1e-2f3a4b5c6d7e', text: 'Which firm is best?' }
			},
			rows: []
		});
	});

	it('writes the detail of a column of detail as it is', async () => {
		const hits: Detail = [
			{ kind: 'mention', trackedBrand: 'Example Ltd', nameVariant: 'Example Limited' },
			{ kind: 'citation', trackedBrand: 'Example Ltd', domain: 'example.com', own: true }
		];
		const table = tableOf(
			[text, { heading: 'hits', holds: 'detail' }],
			[['Example Limited.', hits]]
		);

		expect(await read(table)).toMatchObject({ rows: [{ text: 'Example Limited.', hits }] });
	});

	it('writes text with quotation marks, backslashes, line breaks and characters outside ASCII as JSON escapes them, in UTF-8', async () => {
		const awkward = 'Say "hi"\\\n\tthen go: Ψ, ✓ and 😀';
		const table = tableOf([text], [[awkward]]);

		const bytes = await written(table);

		expect(bytes.includes(Buffer.from('Ψ, ✓ and 😀', 'utf8'))).toBe(true);
		expect(JSON.parse(bytes.toString('utf8'))).toMatchObject({ rows: [{ text: awkward }] });
	});

	it('keys a column whose heading another has already taken by its heading and its place among them, so that no value is lost', async () => {
		const table = tableOf(
			[text, { heading: 'text', holds: 'text' }, answers, { heading: 'text', holds: 'text' }],
			[['first', 'second', 1, 'third']]
		);

		expect(await read(table)).toMatchObject({
			columns: [
				{ name: 'text', holds: 'text' },
				{ name: 'text (2)', holds: 'text' },
				{ name: 'answers', holds: 'number' },
				{ name: 'text (3)', holds: 'text' }
			],
			rows: [{ text: 'first', 'text (2)': 'second', answers: 1, 'text (3)': 'third' }]
		});
	});

	it('gives each row on a line of its own', async () => {
		const table = tableOf([answers], [[1], [2]], [[3]]);

		const lines = (await written(table)).toString('utf8').split('\n');

		expect(lines.slice(1, 4)).toEqual(['{"answers":1},', '{"answers":2},', '{"answers":3}']);
	});

	it('ends with the error of rows that can’t be read, rather than as a whole document', async () => {
		const table = tableOf([text], [['first']], new Error('The database went away.'));

		await expect(written(table)).rejects.toThrow('The database went away.');
	});
});

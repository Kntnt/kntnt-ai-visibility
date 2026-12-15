import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMetricsTest, type MetricsTest } from '#test/metrics.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import type { Cell, Table } from './writers/table.ts';

// The export module's files, at the metrics' seam: the columns of each and
// the rows it holds for a period and filters.

const questions = {
	leeds: 'Who does the books in Leeds?',
	best: 'Which firm is best?'
};

const settings = settingsFile(
	{},
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	brand('Sample Group', ['Sample Group']),
	groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
	question(questions.leeds, 'groups = ["Accounting", "Leeds"]'),
	question(questions.best)
);

/** The 28 days to 31 January 2027. */
const january = { first: '2027-01-04', last: '2027-01-31' };

/** Every row of the file, page after page. */
async function rowsOf(table: Table): Promise<Cell[][]> {
	const rows: Cell[][] = [];
	for await (const page of table.pages) rows.push(...page);
	return rows;
}

describe('the daily counts file', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('has a column of the day, the provider, the question’s id and text, each grouping, the tracked brand’s id and name, whether it is the own brand, and the counts', async () => {
		const table = await test.exportFile({ file: 'daily-counts', period: january });

		expect(table.columns).toEqual([
			{ heading: 'day', holds: 'day' },
			{ heading: 'provider', holds: 'text' },
			{ heading: 'question id', holds: 'text' },
			{ heading: 'question', holds: 'text' },
			{ heading: 'Area', holds: 'text' },
			{ heading: 'Place', holds: 'text' },
			{ heading: 'tracked brand id', holds: 'text' },
			{ heading: 'tracked brand', holds: 'text' },
			{ heading: 'own', holds: 'number' },
			{ heading: 'answers', holds: 'number' },
			{ heading: 'mentions', holds: 'number' },
			{ heading: 'citations', holds: 'number' },
			{ heading: 'exposures', holds: 'number' }
		]);
	});

	it('holds a row of each tracked brand for each day, provider and question with answers counted under the filters, with the question’s group in each grouping', async () => {
		await test.store(
			{ day: '2027-01-10', question: questions.leeds, text: 'Example Ltd and Sample Group.' },
			{ day: '2027-01-10', question: questions.leeds, text: 'See https://example.com/.' },
			{ day: '2027-01-11', provider: 'chatgpt', question: questions.best },
			{ day: '2027-01-12', provider: 'chatgpt', question: questions.leeds, text: 'Sample Group.' },
			{ day: '2027-01-03', question: questions.best, text: 'Example Ltd, before the period.' }
		);
		const leeds = await test.questionId(questions.leeds);
		const best = await test.questionId(questions.best);
		const [own, sample] = (await test.metrics({ period: january })).brands.map(
			(b) => b.trackedBrandId
		);

		const all = await test.exportFile({ file: 'daily-counts', period: january });
		const chatgpt = await test.exportFile({
			file: 'daily-counts',
			period: january,
			providers: ['chatgpt']
		});

		const inLeeds = [leeds, questions.leeds, 'Accounting', 'Leeds'];
		const inNone = [best, questions.best, null, null];
		const rows = await rowsOf(all);
		expect(rows).toEqual([
			['2027-01-10', 'claude', ...inLeeds, own, 'Example Ltd', 1, 2, 1, 1, 2],
			['2027-01-10', 'claude', ...inLeeds, sample, 'Sample Group', 0, 2, 1, 0, 1],
			['2027-01-11', 'chatgpt', ...inNone, own, 'Example Ltd', 1, 1, 0, 0, 0],
			['2027-01-11', 'chatgpt', ...inNone, sample, 'Sample Group', 0, 1, 0, 0, 0],
			['2027-01-12', 'chatgpt', ...inLeeds, own, 'Example Ltd', 1, 1, 0, 0, 0],
			['2027-01-12', 'chatgpt', ...inLeeds, sample, 'Sample Group', 0, 1, 1, 0, 1]
		]);
		expect(await rowsOf(chatgpt)).toEqual(rows.slice(2));
	});
});

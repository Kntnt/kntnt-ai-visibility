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
	domain('sample.test'),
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

describe('the answers file', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('has a column of the answer’s id, day and time, the provider, models and settings, how its run started and how it ended, the question’s id, text and text asked, each grouping, the text and source references, a mention and a citation of each tracked brand, and the hits', async () => {
		const table = await test.exportFile({ file: 'answers', period: january });

		expect(table.columns).toEqual([
			{ heading: 'answer id', holds: 'text' },
			{ heading: 'day', holds: 'day' },
			{ heading: 'time', holds: 'time' },
			{ heading: 'provider', holds: 'text' },
			{ heading: 'model asked for', holds: 'text' },
			{ heading: 'model that answered', holds: 'text' },
			{ heading: 'effort', holds: 'text' },
			{ heading: 'web search', holds: 'number' },
			{ heading: 'country', holds: 'text' },
			{ heading: 'run started by', holds: 'text' },
			{ heading: 'ended', holds: 'text' },
			{ heading: 'question id', holds: 'text' },
			{ heading: 'question', holds: 'text' },
			{ heading: 'asked as', holds: 'text' },
			{ heading: 'Area', holds: 'text' },
			{ heading: 'Place', holds: 'text' },
			{ heading: 'text', holds: 'text' },
			{ heading: 'source references', holds: 'text' },
			{ heading: 'mention: Example Ltd', holds: 'number' },
			{ heading: 'citation: Example Ltd', holds: 'number' },
			{ heading: 'mention: Sample Group', holds: 'number' },
			{ heading: 'citation: Sample Group', holds: 'number' },
			{ heading: 'hits', holds: 'detail' }
		]);
	});

	it('holds a row of each answer counted under the filters, oldest first by day and time, with what it was asked with, its question as it is now and as it was asked, its groups, text and source references, whether it mentions and cites each tracked brand, and its hits in detail', async () => {
		await test.store(
			{
				day: '2027-01-10',
				askedAt: '2027-01-10T06:05:00Z',
				question: questions.leeds,
				text: 'Example Ltd and Sample Group.',
				sourceReferences: [
					{ title: 'Guide', url: 'https://example.com/guide' },
					{
						title: null,
						url: 'https://redirect.test/abc',
						redirect: { followed: true, finalUrl: 'https://www.sample.test/page' }
					},
					{ title: 'Gone', url: 'https://redirect.test/def', redirect: { followed: false } }
				]
			},
			{
				day: '2027-01-11',
				askedAt: '2027-01-11T23:30:00Z',
				provider: 'chatgpt',
				model: 'gpt-6.1',
				modelThatAnswered: 'gpt-6.1-2027-01-01',
				webSearch: false,
				country: null,
				trigger: 'hand',
				finishReason: 'length',
				question: questions.best,
				// Asked before a correction of its question.
				askedAs: 'Which firm is the best?',
				text: 'Nobody, "quoted",\nat length.'
			},
			{ day: '2027-01-03', question: questions.best, text: 'Example Ltd, before the period.' },
			{ day: '2027-01-12', text: 'Example Ltd, awaiting analysis.', analysis: 'none' },
			{
				day: '2027-01-12',
				provider: 'chatgpt',
				question: questions.leeds,
				text: 'Example Ltd, at https://sample.test/x.'
			}
		);
		const leeds = await test.questionId(questions.leeds);
		const best = await test.questionId(questions.best);
		const [own, sample] = (await test.metrics({ period: january })).brands.map(
			(b) => b.trackedBrandId
		);
		const ids = (await test.answers({ period: january, figure: 'basis', page: 1 })).answers
			.map((a) => a.id)
			.toReversed();
		const ofOwn = { trackedBrandId: own, trackedBrand: 'Example Ltd' };
		const ofSample = { trackedBrandId: sample, trackedBrand: 'Sample Group' };

		const all = await test.exportFile({ file: 'answers', period: january });
		const chatgpt = await test.exportFile({
			file: 'answers',
			period: january,
			providers: ['chatgpt']
		});
		const inLeeds = await test.exportFile({ file: 'answers', period: january, groups: ['Leeds'] });

		const rows = await rowsOf(all);
		expect(rows).toEqual([
			[
				ids[0],
				'2027-01-10',
				'2027-01-10T06:05:00.000Z',
				'claude',
				'claude-model',
				'claude-model',
				'medium',
				1,
				'GB',
				'schedule',
				'stop',
				leeds,
				questions.leeds,
				questions.leeds,
				'Accounting',
				'Leeds',
				'Example Ltd and Sample Group.',
				'https://example.com/guide\nhttps://redirect.test/abc https://www.sample.test/page\nhttps://redirect.test/def',
				1,
				1,
				1,
				1,
				[
					{ kind: 'mention', ...ofOwn, nameVariant: 'Example Ltd' },
					{
						kind: 'citation',
						...ofOwn,
						domain: 'example.com',
						address: 'https://example.com/guide'
					},
					{ kind: 'mention', ...ofSample, nameVariant: 'Sample Group' },
					{
						kind: 'citation',
						...ofSample,
						domain: 'sample.test',
						address: 'https://www.sample.test/page'
					}
				]
			],
			[
				ids[1],
				'2027-01-11',
				'2027-01-11T23:30:00.000Z',
				'chatgpt',
				'gpt-6.1',
				'gpt-6.1-2027-01-01',
				'medium',
				0,
				null,
				'hand',
				'length',
				best,
				questions.best,
				'Which firm is the best?',
				null,
				null,
				'Nobody, "quoted",\nat length.',
				null,
				0,
				0,
				0,
				0,
				[]
			],
			[
				ids[2],
				'2027-01-12',
				'2027-01-12T12:00:00.000Z',
				'chatgpt',
				'chatgpt-model',
				'chatgpt-model',
				'medium',
				1,
				'GB',
				'schedule',
				'stop',
				leeds,
				questions.leeds,
				questions.leeds,
				'Accounting',
				'Leeds',
				'Example Ltd, at https://sample.test/x.',
				null,
				1,
				0,
				0,
				1,
				[
					{ kind: 'mention', ...ofOwn, nameVariant: 'Example Ltd' },
					{
						kind: 'citation',
						...ofSample,
						domain: 'sample.test',
						address: 'https://sample.test/x'
					}
				]
			]
		]);
		expect(ids).toHaveLength(3);
		expect(await rowsOf(chatgpt)).toEqual(rows.slice(1));
		expect(await rowsOf(inLeeds)).toEqual([rows[0], rows[2]]);
	});
});

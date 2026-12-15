import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMetricsTest, type MetricsTest } from '#test/metrics.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import { newcombe, wilson } from './intervals.ts';
import type { Cell, Column, Table } from './writers/table.ts';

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

/** The columns, each by its heading in English and what it holds. */
const kinds = (columns: Column[]) => columns.map(({ heading, holds }) => ({ heading, holds }));

/** The columns' headings in the language, each a column's own heading where it has none in another. */
const headingsIn = (language: 'en' | 'sv', { columns }: Table) =>
	columns.map((column) => column.headings?.[language] ?? column.heading);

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

		expect(kinds(table.columns)).toEqual([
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

	it('heads its columns in Swedish too, the groupings and the tracked brands by their names, and in English as in CSV', async () => {
		const table = await test.exportFile({ file: 'daily-counts', period: january });

		expect(headingsIn('sv', table)).toEqual([
			'dag',
			'leverantör',
			'fråge-id',
			'fråga',
			'Area',
			'Place',
			'id för bevakat varumärke',
			'bevakat varumärke',
			'eget',
			'svar',
			'omnämnanden',
			'hänvisningar',
			'exponeringar'
		]);
		expect(headingsIn('en', table)).toEqual(table.columns.map((c) => c.heading));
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

		expect(kinds(table.columns)).toEqual([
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

	it('heads its columns in Swedish too, the groupings by their names, and in English as in CSV', async () => {
		const table = await test.exportFile({ file: 'answers', period: january });

		expect(headingsIn('sv', table)).toEqual([
			'svars-id',
			'dag',
			'tid',
			'leverantör',
			'modell som efterfrågades',
			'modell som svarade',
			'ansträngning',
			'webbsökning',
			'land',
			'körning startad av',
			'avslutades',
			'fråge-id',
			'fråga',
			'ställd som',
			'Area',
			'Place',
			'text',
			'källhänvisningar',
			'omnämnande: Example Ltd',
			'hänvisning: Example Ltd',
			'omnämnande: Sample Group',
			'hänvisning: Sample Group',
			'hits'
		]);
		expect(headingsIn('en', table)).toEqual(table.columns.map((c) => c.heading));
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

describe('the figures file', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('has a column of the breakdown, of what its row is, of the tracked brand and the metric, of the value with its margin of error, of the comparison’s, and of the change with its margin of error', async () => {
		const table = await test.exportFile({ file: 'figures', period: january });

		expect(kinds(table.columns)).toEqual([
			{ heading: 'breakdown', holds: 'text' },
			{ heading: 'question id', holds: 'text' },
			{ heading: 'question', holds: 'text' },
			{ heading: 'provider', holds: 'text' },
			{ heading: 'grouping', holds: 'text' },
			{ heading: 'group', holds: 'text' },
			{ heading: 'day', holds: 'day' },
			{ heading: 'tracked brand id', holds: 'text' },
			{ heading: 'tracked brand', holds: 'text' },
			{ heading: 'metric', holds: 'text' },
			{ heading: 'answers with a hit', holds: 'number' },
			{ heading: 'basis', holds: 'number' },
			{ heading: 'rate', holds: 'rate' },
			{ heading: 'rate lower bound', holds: 'rate' },
			{ heading: 'rate upper bound', holds: 'rate' },
			{ heading: 'comparison', holds: 'text' },
			{ heading: 'comparison answers with a hit', holds: 'number' },
			{ heading: 'comparison basis', holds: 'number' },
			{ heading: 'comparison rate', holds: 'rate' },
			{ heading: 'change', holds: 'number' },
			{ heading: 'change lower bound', holds: 'number' },
			{ heading: 'change upper bound', holds: 'number' },
			{ heading: 'clear', holds: 'number' }
		]);
	});

	it('heads its columns in Swedish too, and in English as in CSV', async () => {
		const table = await test.exportFile({ file: 'figures', period: january });

		expect(headingsIn('sv', table)).toEqual([
			'uppdelning',
			'fråge-id',
			'fråga',
			'leverantör',
			'gruppering',
			'grupp',
			'dag',
			'id för bevakat varumärke',
			'bevakat varumärke',
			'mätetal',
			'svar med träff',
			'underlag',
			'andel',
			'andelens nedre gräns',
			'andelens övre gräns',
			'jämförelse',
			'jämförelsens svar med träff',
			'jämförelsens underlag',
			'jämförelsens andel',
			'förändring',
			'förändringens nedre gräns',
			'förändringens övre gräns',
			'tydlig'
		]);
		expect(headingsIn('en', table)).toEqual(table.columns.map((c) => c.heading));
	});

	/**
	 * Stores three answers in January, the period, and two in the previous
	 * period: in January, from Claude to Leeds' question, one that mentions
	 * both tracked brands and one that cites the own brand, and from ChatGPT
	 * to the other question, one with no hit; in the previous period, from
	 * Claude to Leeds' question, one that mentions the own brand, and from
	 * ChatGPT to the other question, one with no hit.
	 */
	const storeJanuaryAndBefore = () =>
		test.store(
			{ day: '2027-01-10', question: questions.leeds, text: 'Example Ltd and Sample Group.' },
			{ day: '2027-01-10', question: questions.leeds, text: 'See https://example.com/.' },
			{ day: '2027-01-11', provider: 'chatgpt', question: questions.best },
			{
				day: '2027-01-02',
				question: questions.leeds,
				text: 'Example Ltd, in the previous period.'
			},
			{ day: '2026-12-20', provider: 'chatgpt', question: questions.best }
		);

	it('holds the own brand’s three metrics in total, each with the answers with a hit, the basis, the rate and its margin of error, the comparison’s, and the change with its margin of error', async () => {
		await storeJanuaryAndBefore();
		const [own] = await trackedBrandIds();

		const table = await test.exportFile({
			file: 'figures',
			period: january,
			comparison: 'previous'
		});

		const totals = (await rowsOf(table)).filter((row) => row[0] === 'total');
		const ofTotal = ['total', null, null, null, null, null, null, own, 'Example Ltd'];
		expect(totals).toEqual([
			[
				...ofTotal,
				'exposure',
				...share(2, 3),
				...compared('previous', 1, 2),
				...change(2, 3, 1, 2)
			],
			[...ofTotal, 'mention', ...share(1, 3), ...compared('previous', 1, 2), ...change(1, 3, 1, 2)],
			[...ofTotal, 'citation', ...share(1, 3), ...compared('previous', 0, 2), ...change(1, 3, 0, 2)]
		]);
	});

	it('holds every tracked brand’s three metrics, in the order of the settings with the own brand first', async () => {
		await storeJanuaryAndBefore();
		const [own, sample] = await trackedBrandIds();

		const table = await test.exportFile({
			file: 'figures',
			period: january,
			comparison: 'previous'
		});

		const brands = (await rowsOf(table)).filter((row) => row[0] === 'brand');
		const ofOwn = ['brand', null, null, null, null, null, null, own, 'Example Ltd'];
		const ofSample = ['brand', null, null, null, null, null, null, sample, 'Sample Group'];
		expect(brands).toEqual([
			[...ofOwn, 'exposure', ...share(2, 3), ...compared('previous', 1, 2), ...change(2, 3, 1, 2)],
			[...ofOwn, 'mention', ...share(1, 3), ...compared('previous', 1, 2), ...change(1, 3, 1, 2)],
			[...ofOwn, 'citation', ...share(1, 3), ...compared('previous', 0, 2), ...change(1, 3, 0, 2)],
			[
				...ofSample,
				'exposure',
				...share(1, 3),
				...compared('previous', 0, 2),
				...change(1, 3, 0, 2)
			],
			[
				...ofSample,
				'mention',
				...share(1, 3),
				...compared('previous', 0, 2),
				...change(1, 3, 0, 2)
			],
			[
				...ofSample,
				'citation',
				...share(0, 3),
				...compared('previous', 0, 2),
				...change(0, 3, 0, 2)
			]
		]);
	});

	it('holds the own brand’s three metrics by question, with its id and text, and by provider, in the order of the settings', async () => {
		await storeJanuaryAndBefore();
		const [own] = await trackedBrandIds();
		const leeds = await test.questionId(questions.leeds);
		const best = await test.questionId(questions.best);

		const table = await test.exportFile({
			file: 'figures',
			period: january,
			comparison: 'previous'
		});

		const rows = await rowsOf(table);
		const ownBrand = [own, 'Example Ltd'];
		const ofLeeds = ['question', leeds, questions.leeds, null, null, null, null, ...ownBrand];
		const ofBest = ['question', best, questions.best, null, null, null, null, ...ownBrand];
		expect(rows.filter((row) => row[0] === 'question')).toEqual([
			[
				...ofLeeds,
				'exposure',
				...share(2, 2),
				...compared('previous', 1, 1),
				...change(2, 2, 1, 1)
			],
			[...ofLeeds, 'mention', ...share(1, 2), ...compared('previous', 1, 1), ...change(1, 2, 1, 1)],
			[
				...ofLeeds,
				'citation',
				...share(1, 2),
				...compared('previous', 0, 1),
				...change(1, 2, 0, 1)
			],
			[...ofBest, 'exposure', ...share(0, 1), ...compared('previous', 0, 1), ...change(0, 1, 0, 1)],
			[...ofBest, 'mention', ...share(0, 1), ...compared('previous', 0, 1), ...change(0, 1, 0, 1)],
			[...ofBest, 'citation', ...share(0, 1), ...compared('previous', 0, 1), ...change(0, 1, 0, 1)]
		]);
		const ofClaude = ['provider', null, null, 'claude', null, null, null, ...ownBrand];
		const ofChatgpt = ['provider', null, null, 'chatgpt', null, null, null, ...ownBrand];
		expect(rows.filter((row) => row[0] === 'provider')).toEqual([
			[
				...ofClaude,
				'exposure',
				...share(2, 2),
				...compared('previous', 1, 1),
				...change(2, 2, 1, 1)
			],
			[
				...ofClaude,
				'mention',
				...share(1, 2),
				...compared('previous', 1, 1),
				...change(1, 2, 1, 1)
			],
			[
				...ofClaude,
				'citation',
				...share(1, 2),
				...compared('previous', 0, 1),
				...change(1, 2, 0, 1)
			],
			[
				...ofChatgpt,
				'exposure',
				...share(0, 1),
				...compared('previous', 0, 1),
				...change(0, 1, 0, 1)
			],
			[
				...ofChatgpt,
				'mention',
				...share(0, 1),
				...compared('previous', 0, 1),
				...change(0, 1, 0, 1)
			],
			[
				...ofChatgpt,
				'citation',
				...share(0, 1),
				...compared('previous', 0, 1),
				...change(0, 1, 0, 1)
			]
		]);
	});

	it('holds the own brand’s three metrics by group, grouping by grouping in the order of the settings, with the row of the answers in none of its groups last, and only the rows of what has answers, as the Overview’s table', async () => {
		await storeJanuaryAndBefore();
		const [own] = await trackedBrandIds();

		const table = await test.exportFile({
			file: 'figures',
			period: january,
			comparison: 'previous'
		});

		const groups = (await rowsOf(table)).filter((row) => row[0] === 'group');
		const of = (grouping: string, group: string | null) => [
			...['group', null, null, null, grouping, group, null, own, 'Example Ltd']
		];
		/** The values of Leeds' question, which is in Accounting and Leeds, and of the other question, which is in no group. */
		const leeds = (row: Cell[]) =>
			valueRows(row, 'previous', [2, 2, 1, 1], [1, 2, 1, 1], [1, 2, 0, 1]);
		const best = (row: Cell[]) =>
			valueRows(row, 'previous', [0, 1, 0, 1], [0, 1, 0, 1], [0, 1, 0, 1]);
		expect(groups).toEqual([
			...leeds(of('Area', 'Accounting')),
			...best(of('Area', null)),
			...leeds(of('Place', 'Leeds')),
			...best(of('Place', null))
		]);
	});

	it('holds, of a period whose answers and comparison’s answers are none, the total with no rate and no comparison, and none of the breakdowns, as the Overview', async () => {
		await test.store({ day: '2026-06-01', text: 'Example Ltd, long before.' });
		const [own] = await trackedBrandIds();

		const table = await test.exportFile({
			file: 'figures',
			period: january,
			comparison: 'previous'
		});

		const none = Array<null>(11).fill(null);
		const ofTotal = ['total', null, null, null, null, null, null, own, 'Example Ltd'];
		expect((await rowsOf(table)).filter((row) => row[0] !== 'daily')).toEqual([
			[...ofTotal, 'exposure', 0, 0, ...none],
			[...ofTotal, 'mention', 0, 0, ...none],
			[...ofTotal, 'citation', 0, 0, ...none]
		]);
	});

	it('holds every tracked brand’s daily values, of the 28 days up to each day of the period, with the comparison’s day’s in the same place, and no change, oldest first', async () => {
		await test.store(
			{ day: '2027-01-01', text: 'Nobody, in the first comparison day’s 28 days alone.' },
			{ day: '2027-01-03', text: 'Example Ltd and Sample Group, in all but the last day’s.' },
			{ day: '2027-01-31', text: 'See https://example.com/, on the last day.' }
		);
		const [own, sample] = await trackedBrandIds();

		const table = await test.exportFile({
			file: 'figures',
			period: { first: '2027-01-30', last: '2027-01-31' },
			comparison: 'previous'
		});

		const daily = (await rowsOf(table)).filter((row) => row[0] === 'daily');
		const of = (day: string, brand: Cell, name: string) => [
			...['daily', null, null, null, null, null, day, brand, name]
		];
		/** The rows of the three metrics, each from its answers with a hit and basis on the day and on the comparison’s, with no change. */
		const dayRows = (row: Cell[], ...counts: [number, number, number, number][]) =>
			(['exposure', 'mention', 'citation'] as const).map((metric, i) => {
				const [withHit, basis, thenWithHit, thenBasis] = counts[i];
				return [
					...row,
					metric,
					...share(withHit, basis),
					...compared('previous', thenWithHit, thenBasis),
					...[null, null, null, null]
				];
			});
		expect(daily).toEqual([
			...dayRows(of('2027-01-30', own, 'Example Ltd'), [1, 1, 1, 2], [1, 1, 1, 2], [0, 1, 0, 2]),
			...dayRows(
				of('2027-01-30', sample, 'Sample Group'),
				[1, 1, 1, 2],
				[1, 1, 1, 2],
				[0, 1, 0, 2]
			),
			...dayRows(of('2027-01-31', own, 'Example Ltd'), [1, 1, 1, 1], [0, 1, 1, 1], [1, 1, 0, 1]),
			...dayRows(of('2027-01-31', sample, 'Sample Group'), [0, 1, 1, 1], [0, 1, 1, 1], [0, 1, 0, 1])
		]);
	});

	it('leaves the comparison’s columns and the change’s empty in every row without a comparison', async () => {
		await storeJanuaryAndBefore();

		const none = await test.exportFile({ file: 'figures', period: january, comparison: 'none' });
		// No answers a year earlier.
		const year = await test.exportFile({ file: 'figures', period: january, comparison: 'year' });

		const rows = [...(await rowsOf(none)), ...(await rowsOf(year))];
		expect(rows.length).toBeGreaterThan(0);
		for (const row of rows) expect(comparedAndChange(row)).toEqual(empty);
	});

	it('leaves the comparison’s columns and the change’s empty in a row whose comparison has no answers', async () => {
		await test.store(
			{ day: '2027-01-10', question: questions.leeds, text: 'Example Ltd.' },
			{ day: '2027-01-11', provider: 'chatgpt', question: questions.best, text: 'Example Ltd.' },
			{ day: '2027-01-02', question: questions.leeds, text: 'Nobody, in the previous period.' }
		);

		const table = await test.exportFile({
			file: 'figures',
			period: january,
			comparison: 'previous'
		});

		const rows = await rowsOf(table);
		const questionRows = rows.filter((row) => row[0] === 'question');
		expect(questionRows.map((row) => [row[2], row[9], ...comparedAndChange(row)])).toEqual([
			[questions.leeds, 'exposure', ...compared('previous', 0, 1), ...change(1, 1, 0, 1)],
			[questions.leeds, 'mention', ...compared('previous', 0, 1), ...change(1, 1, 0, 1)],
			[questions.leeds, 'citation', ...compared('previous', 0, 1), ...change(0, 1, 0, 1)],
			[questions.best, 'exposure', ...empty],
			[questions.best, 'mention', ...empty],
			[questions.best, 'citation', ...empty]
		]);
		// The comparison’s first day’s 28 days, to 7 December, hold no answers.
		const firstDay = rows.filter((row) => row[0] === 'daily' && row[6] === january.first);
		expect(firstDay.map(comparedAndChange)).toEqual(Array(6).fill(empty));
	});

	it('compares by default as the Overview does: with a year earlier where that holds answers, else with the previous period', async () => {
		await storeJanuaryAndBefore();
		const kinds = async () => {
			const rows = await rowsOf(await test.exportFile({ file: 'figures', period: january }));
			return new Set(rows.filter((row) => row[0] === 'total').map((row) => row[15]));
		};

		expect(await kinds()).toEqual(new Set(['previous']));
		await test.store({ day: '2026-01-10', text: 'Example Ltd, a year earlier.' });
		expect(await kinds()).toEqual(new Set(['year']));
	});

	it('holds the values of the answers that the filters let through, every breakdown narrowed as the Overview’s', async () => {
		await storeJanuaryAndBefore();
		const [own, sample] = await trackedBrandIds();
		const best = await test.questionId(questions.best);

		const table = await test.exportFile({
			file: 'figures',
			period: january,
			comparison: 'previous',
			providers: ['chatgpt']
		});

		const rows = (await rowsOf(table)).filter((row) => row[0] !== 'daily');
		const ownBrand = [own, 'Example Ltd'];
		/** The values of ChatGPT’s answers, one in each window, to the other question, in no group, with no hit. */
		const noHit = (row: Cell[]) =>
			valueRows(row, 'previous', [0, 1, 0, 1], [0, 1, 0, 1], [0, 1, 0, 1]);
		expect(rows).toEqual([
			...noHit(['total', null, null, null, null, null, null, ...ownBrand]),
			...noHit(['brand', null, null, null, null, null, null, ...ownBrand]),
			...noHit(['brand', null, null, null, null, null, null, sample, 'Sample Group']),
			...noHit(['question', best, questions.best, null, null, null, null, ...ownBrand]),
			...noHit(['provider', null, null, 'chatgpt', null, null, null, ...ownBrand]),
			...noHit(['group', null, null, null, 'Area', null, null, ...ownBrand]),
			...noHit(['group', null, null, null, 'Place', null, null, ...ownBrand])
		]);
	});

	/** The ids of the tracked brands, in the order of the settings with the own brand, Example Ltd, first, and then Sample Group. */
	async function trackedBrandIds(): Promise<string[]> {
		const { brands } = await test.metrics({ period: january });
		return brands.map((b) => b.trackedBrandId);
	}
});

/** A row's cells of the comparison and of the change. */
const comparedAndChange = (row: Cell[]) => row.slice(15);

/** The cells of the comparison and of the change of a row with neither. */
const empty = Array<null>(8).fill(null);

/**
 * The rows of the exposure, mention and citation rates of what a row is
 * of, with the comparison of the kind, from each one's answers with a hit
 * and basis in the period and in the comparison.
 */
function valueRows(
	of: Cell[],
	kind: 'year' | 'previous',
	...counts: [number, number, number, number][]
): Cell[][] {
	return (['exposure', 'mention', 'citation'] as const).map((metric, i) => {
		const [withHit, basis, thenWithHit, thenBasis] = counts[i];
		return [
			...of,
			metric,
			...share(withHit, basis),
			...compared(kind, thenWithHit, thenBasis),
			...change(withHit, basis, thenWithHit, thenBasis)
		];
	});
}

/** The cells of a value of answers with a hit in a basis: the two, the rate, and its margin of error by Wilson's method. */
function share(withHit: number, basis: number): Cell[] {
	if (basis === 0) return [withHit, basis, null, null, null];
	const { low, high } = wilson(withHit, basis);
	return [withHit, basis, withHit / basis, low, high];
}

/** The cells of the comparison's value: its kind, the answers with a hit, the basis and the rate. */
function compared(kind: 'year' | 'previous', withHit: number, basis: number): Cell[] {
	return [kind, withHit, basis, withHit / basis];
}

/**
 * The cells of the change from the comparison's value to the value: the
 * difference in percentage points, and its margin of error by Newcombe's
 * method, in points too, and whether it is clear, which it is when that
 * leaves out zero.
 */
function change(withHit: number, basis: number, thenWithHit: number, thenBasis: number): Cell[] {
	const { low, high } = newcombe(withHit, basis, thenWithHit, thenBasis);
	const points = 100 * (withHit / basis - thenWithHit / thenBasis);
	return [points, 100 * low, 100 * high, low > 0 || high < 0 ? 1 : 0];
}

describe('what a file holds', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('says of each file the organisation, the file, the period, the filters, none here, and when it was made, and of the answers and the daily counts that they hold no comparison', async () => {
		await test.store(
			{ day: '2027-01-10', question: questions.leeds },
			{ day: '2026-01-10', question: questions.leeds }
		);
		const madeAt = new Date('2027-02-01T10:15:00Z');

		for (const file of ['answers', 'figures', 'daily-counts'] as const) {
			const { about } = await test.exportFile({ file, period: january, madeAt });

			expect(about, file).toEqual({
				organisation: { slug: 'example', name: 'Example Ltd', timeZone: 'Europe/London' },
				file,
				period: january,
				comparison:
					file === 'figures' ? { kind: 'year', first: '2026-01-04', last: '2026-01-31' } : null,
				filters: { providers: [], groups: [], question: null },
				madeAt
			});
		}
	});

	it('says which comparison the figures hold: the one asked for, the one the Overview falls back to, or none', async () => {
		await test.store({ day: '2027-01-02', question: questions.leeds });
		const comparison = async (asked?: 'year' | 'previous' | 'none') =>
			(await test.exportFile({ file: 'figures', period: january, comparison: asked })).about
				.comparison;

		expect(await comparison()).toEqual({
			kind: 'previous',
			first: '2026-12-07',
			last: '2027-01-03'
		});
		expect(await comparison('year')).toEqual({
			kind: 'year',
			first: '2026-01-04',
			last: '2026-01-31'
		});
		expect(await comparison('none')).toBeNull();
	});

	it('says which filters a file is under: the providers, the groups, each with its grouping, in the order of the settings, and the question, with its text', async () => {
		const leeds = await test.questionId(questions.leeds);

		const grouped = await test.exportFile({
			file: 'daily-counts',
			period: january,
			providers: ['chatgpt', 'claude'],
			groups: ['Leeds', 'Payroll', 'Accounting']
		});
		const asked = await test.exportFile({ file: 'answers', period: january, question: leeds });

		expect(grouped.about.filters).toEqual({
			providers: ['chatgpt', 'claude'],
			groups: [
				{ grouping: 'Area', group: 'Accounting' },
				{ grouping: 'Area', group: 'Payroll' },
				{ grouping: 'Place', group: 'Leeds' }
			],
			question: null
		});
		expect(asked.about.filters).toEqual({
			providers: [],
			groups: [],
			question: { id: leeds, text: questions.leeds }
		});
	});

	it('names a question that the organisation doesn’t have by its id alone', async () => {
		const id = '0b5c3a52-7e4f-4a7e-9d1e-2f3a4b5c6d7e';

		const { about } = await test.exportFile({ file: 'answers', period: january, question: id });

		expect(about.filters.question).toEqual({ id, text: null });
	});
});

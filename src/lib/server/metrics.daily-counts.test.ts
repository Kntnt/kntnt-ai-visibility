import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMetricsTest, type MetricsTest } from '#test/metrics.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import { daysBefore } from '#lib/days.ts';
import {
	allDailyCounts,
	daysInAPage,
	type CountsRequest,
	type DailyCount,
	type DailyCounts,
	type Values
} from './metrics.ts';

// The daily counts, from the third function of the metrics module: for each
// day, provider and question with answers counted, a row for each tracked
// brand with the answers and how many of them mention, cite and expose it.

/** The settings but the organisation and its schedule. */
const parts = [
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	brand('Sample Group', ['Sample Group', 'Sample']),
	domain('sample.test'),
	brand('Demo Partners', ['Demo Partners']),
	question('Which firm is best?'),
	question('Who runs payroll?')
];

const settings = settingsFile({}, ...parts);

/** The 28 days to 31 January 2027. */
const january = { first: '2027-01-04', last: '2027-01-31' };

/** Every row of the daily counts, page after page. */
async function rowsOf(counts: DailyCounts): Promise<DailyCount[]> {
	const rows: DailyCount[] = [];
	for await (const page of counts.pages) rows.push(...page);
	return rows;
}

describe('the daily counts', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('give, for each day, provider and question with answers counted, a row for each tracked brand, also one with no hit, with the answers and how many of them mention, cite and expose it', async () => {
		await test.store(
			{ day: '2027-01-10', question: 'Which firm is best?', text: 'Example Ltd and Sample.' },
			{ day: '2027-01-10', question: 'Which firm is best?', text: 'See https://example.com/.' },
			{
				day: '2027-01-10',
				question: 'Which firm is best?',
				text: 'Example Ltd, at https://example.com/.'
			},
			{ day: '2027-01-10', provider: 'chatgpt', question: 'Who runs payroll?' },
			{ day: '2027-01-11', question: 'Who runs payroll?', text: 'Sample Group.' }
		);
		const best = await test.questionId('Which firm is best?');
		const payroll = await test.questionId('Who runs payroll?');

		const counts = await test.dailyCounts({ period: january });

		const brands = counts.trackedBrands.map((b) => [b.name, b.own]);
		expect(brands).toEqual([
			['Example Ltd', true],
			['Sample Group', false],
			['Demo Partners', false]
		]);
		const nameOf = (id: string) => counts.trackedBrands.find((b) => b.trackedBrandId === id)!.name;
		const questionOf = (id: string) => (id === best ? 'best' : id === payroll ? 'payroll' : id);
		expect(
			(await rowsOf(counts)).map((r) => [
				r.day,
				r.provider,
				questionOf(r.questionId),
				nameOf(r.trackedBrandId),
				`${r.answers}: ${r.mentions} M, ${r.citations} C, ${r.exposures} E`
			])
		).toEqual([
			['2027-01-10', 'claude', 'best', 'Example Ltd', '3: 2 M, 2 C, 3 E'],
			['2027-01-10', 'claude', 'best', 'Sample Group', '3: 1 M, 0 C, 1 E'],
			['2027-01-10', 'claude', 'best', 'Demo Partners', '3: 0 M, 0 C, 0 E'],
			['2027-01-10', 'chatgpt', 'payroll', 'Example Ltd', '1: 0 M, 0 C, 0 E'],
			['2027-01-10', 'chatgpt', 'payroll', 'Sample Group', '1: 0 M, 0 C, 0 E'],
			['2027-01-10', 'chatgpt', 'payroll', 'Demo Partners', '1: 0 M, 0 C, 0 E'],
			['2027-01-11', 'claude', 'payroll', 'Example Ltd', '1: 0 M, 0 C, 0 E'],
			['2027-01-11', 'claude', 'payroll', 'Sample Group', '1: 1 M, 0 C, 1 E'],
			['2027-01-11', 'claude', 'payroll', 'Demo Partners', '1: 0 M, 0 C, 0 E']
		]);
	});

	it('count the answers that the metrics count: none before the measurement start, none awaiting analysis or analysed by older rules, no failed call and none outside the period', async () => {
		await test.importSettings(settingsFile({ measurementStart: '2027-01-06' }, ...parts));
		await test.store(
			{ day: '2027-01-03', text: 'Example Ltd, before the period.' },
			{ day: '2027-01-05', text: 'Example Ltd, before the measurement start.' },
			{ day: '2027-01-06', text: 'Example Ltd, on the measurement start.' },
			{ day: '2027-01-06', text: 'Example Ltd, awaiting analysis.', analysis: 'none' },
			{ day: '2027-01-07', text: 'Example Ltd, analysed by older rules.', analysis: 'outdated' },
			{ day: '2027-02-01', text: 'Example Ltd, after the period.' }
		);
		await test.storeFailedCalls({ day: '2027-01-08' }, { day: '2027-01-09', trigger: 'hand' });

		const counts = await test.dailyCounts({ period: january });

		expect((await rowsOf(counts)).map((r) => [r.day, r.answers, r.mentions])).toEqual([
			['2027-01-06', 1, 1],
			['2027-01-06', 1, 0],
			['2027-01-06', 1, 0]
		]);
	});

	it('give the rows of a period that holds more days with answers than a page holds, page after page, oldest first', async () => {
		const days = Array.from({ length: daysInAPage + 3 }, (_, i) => daysBefore('2027-02-28', i));
		await test.store(...days.map((day) => ({ day, text: 'Example Ltd.' })));

		const counts = await test.dailyCounts({ period: { first: '2026-12-01', last: '2027-02-28' } });
		const pages: DailyCount[][] = [];
		for await (const page of counts.pages) pages.push(page);

		expect(pages.map((rows) => new Set(rows.map((r) => r.day)).size)).toEqual([daysInAPage, 3]);
		expect(pages.flat().map((r) => [r.day, r.answers, r.mentions])).toEqual(
			days.toSorted().flatMap((day) => [
				[day, 1, 1],
				[day, 1, 0],
				[day, 1, 0]
			])
		);
	});

	it('read at once in a transaction, as a day’s delivery reads them, give the rows the pages give, in its snapshot', async () => {
		const days = Array.from({ length: daysInAPage + 3 }, (_, i) => daysBefore('2027-01-31', i));
		await test.store(...days.map((day) => ({ day, text: 'Example Ltd.' })));
		const period = { first: '2026-12-01', last: '2027-01-31' };
		const paged = await rowsOf(await test.dailyCounts({ period }));
		const request = { organisationId: test.organisationId, period };

		await test.database.db.transaction(
			async (tx) => {
				expect(await allDailyCounts(tx, request)).toEqual(paged);
				// An answer stored meanwhile is outside the transaction's snapshot.
				await test.store({ day: '2027-01-31', text: 'Sample Group.' });
				expect(await allDailyCounts(tx, request)).toEqual(paged);
			},
			{ isolationLevel: 'repeatable read', accessMode: 'read only' }
		);
		expect(await allDailyCounts(test.database.db, request)).not.toEqual(paged);
	});
});

describe('the daily counts, added up', () => {
	const questions = {
		leeds: 'Who does the books in Leeds?',
		payroll: 'Who runs payroll?',
		best: 'Which firm is best?'
	};
	const brands = ['Example Ltd', 'Sample Group', 'Demo Partners'];

	/** The texts of the answers, each with the brands it mentions and cites. */
	const kinds = [
		{ text: 'Example Ltd.', mentions: ['Example Ltd'], citations: [] },
		{ text: 'See https://example.com/.', mentions: [], citations: ['Example Ltd'] },
		{
			text: 'Example Ltd, at https://example.com/.',
			mentions: ['Example Ltd'],
			citations: ['Example Ltd']
		},
		{
			text: 'Sample Group and Demo Partners.',
			mentions: ['Sample Group', 'Demo Partners'],
			citations: []
		},
		{
			text: 'Example Ltd, or https://sample.test/.',
			mentions: ['Example Ltd'],
			citations: ['Sample Group']
		},
		{ text: 'Nobody.', mentions: [], citations: [] }
	];

	/** The answers stored: every third day of January, from both providers to every question, each of a kind in turn. */
	const answers = Array.from(
		{ length: 10 },
		(_, i) => `2027-01-${String(4 + 3 * i).padStart(2, '0')}`
	).flatMap((day, i) =>
		(['claude', 'chatgpt'] as const).flatMap((provider, p) =>
			Object.values(questions).map((question, q) => ({
				day,
				provider,
				question,
				...kinds[(i + 2 * p + q) % kinds.length]
			}))
		)
	);
	type Described = (typeof answers)[number];

	/** The groups of each question, by the name of their grouping. */
	const groupsOf: Record<string, Record<string, string>> = {
		[questions.leeds]: { Area: 'Accounting', Place: 'Leeds' },
		[questions.payroll]: { Area: 'Payroll' },
		[questions.best]: {}
	};

	const settings = settingsFile(
		{},
		domain('example.com'),
		provider('claude'),
		provider('chatgpt'),
		brand('Sample Group', ['Sample Group']),
		domain('sample.test'),
		brand('Demo Partners', ['Demo Partners']),
		groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
		question(questions.leeds, 'groups = ["Accounting", "Leeds"]'),
		question(questions.payroll, 'groups = ["Payroll"]'),
		question(questions.best)
	);

	/** What is counted of some answers for a brand: the answers, and those that mention, cite and expose it. */
	const counted = (brand: string, answers: Described[]) => ({
		answers: answers.length,
		mentions: answers.filter((a) => a.mentions.includes(brand)).length,
		citations: answers.filter((a) => a.citations.includes(brand)).length,
		exposures: answers.filter((a) => a.mentions.includes(brand) || a.citations.includes(brand))
			.length
	});

	/** The daily counts' rows of a brand, added up. */
	const added = (rows: DailyCount[]) => ({
		answers: rows.reduce((sum, r) => sum + r.answers, 0),
		mentions: rows.reduce((sum, r) => sum + r.mentions, 0),
		citations: rows.reduce((sum, r) => sum + r.citations, 0),
		exposures: rows.reduce((sum, r) => sum + r.exposures, 0)
	});

	/** What a metric value counts, as the daily counts do. */
	const fromValues = (values: Values) => ({
		answers: values.basis,
		mentions: values.mention.answersWithHit,
		citations: values.citation.answersWithHit,
		exposures: values.exposure.answersWithHit
	});

	let test: MetricsTest;

	beforeEach(async () => {
		test = await startMetricsTest(settings);
		await test.store(...answers);
	});
	afterEach(() => test.drop());

	const filters: [
		string,
		Omit<CountsRequest, 'organisationId' | 'period'>,
		(a: Described) => boolean
	][] = [
		['no filter', {}, () => true],
		['one provider', { providers: ['chatgpt'] }, (a) => a.provider === 'chatgpt'],
		[
			'two groups of a grouping',
			{ groups: ['Accounting', 'Payroll'] },
			(a) => ['Accounting', 'Payroll'].includes(groupsOf[a.question].Area)
		],
		[
			'groups of two groupings',
			{ groups: ['Accounting', 'Leeds'] },
			(a) => groupsOf[a.question].Area === 'Accounting' && groupsOf[a.question].Place === 'Leeds'
		],
		// The question by its text, which the test gives by its id.
		['one question', { question: questions.payroll }, (a) => a.question === questions.payroll]
	];

	for (const [name, filter, passes] of filters) {
		it(`add up to the values of the metrics for the same period, in total and by provider, question and group, under ${name}`, async () => {
			const period = { first: '2027-01-07', last: '2027-01-28' };
			const inPeriod = answers.filter(
				(a) => period.first <= a.day && a.day <= period.last && passes(a)
			);
			const request = {
				period,
				...filter,
				question: filter.question && (await test.questionId(filter.question))
			};
			const counts = await test.dailyCounts(request);
			const metrics = await test.metrics({ ...request, comparison: 'none' });
			const rows = await rowsOf(counts);
			const brandId = (name: string) =>
				counts.trackedBrands.find((b) => b.name === name)!.trackedBrandId;
			const own = (r: DailyCount) => r.trackedBrandId === brandId('Example Ltd');
			const questionText = (r: DailyCount) =>
				counts.questions.find((q) => q.questionId === r.questionId)!.text;

			for (const brand of brands) {
				const ofBrand = rows.filter((r) => r.trackedBrandId === brandId(brand));
				expect(added(ofBrand)).toEqual(counted(brand, inPeriod));
				expect(fromValues(metrics.brands.find((b) => b.name === brand)!)).toEqual(
					counted(brand, inPeriod)
				);
			}
			for (const p of ['claude', 'chatgpt']) {
				const expected = counted(
					'Example Ltd',
					inPeriod.filter((a) => a.provider === p)
				);
				expect(added(rows.filter((r) => own(r) && r.provider === p))).toEqual(expected);
				const values = metrics.byProvider.find((v) => v.provider === p);
				expect(values === undefined ? counted('Example Ltd', []) : fromValues(values)).toEqual(
					expected
				);
			}
			for (const q of Object.values(questions)) {
				const expected = counted(
					'Example Ltd',
					inPeriod.filter((a) => a.question === q)
				);
				expect(added(rows.filter((r) => own(r) && questionText(r) === q))).toEqual(expected);
				const values = metrics.byQuestion.find((v) => v.text === q);
				expect(values === undefined ? counted('Example Ltd', []) : fromValues(values)).toEqual(
					expected
				);
			}
			for (const { grouping, groups } of metrics.byGroup) {
				for (const { group, ...values } of groups) {
					const expected = counted(
						'Example Ltd',
						inPeriod.filter((a) => (groupsOf[a.question][grouping] ?? null) === group)
					);
					const groupOf = (r: DailyCount) =>
						counts.questions
							.find((q) => q.questionId === r.questionId)!
							.groups.find((g) => g.grouping === grouping)?.group ?? null;
					expect(added(rows.filter((r) => own(r) && groupOf(r) === group))).toEqual(expected);
					expect(fromValues(values)).toEqual(expected);
				}
			}
		});
	}
});

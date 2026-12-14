import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMetricsTest, type MetricsTest } from '#test/metrics.ts';
import {
	brand,
	domain,
	groupings,
	organisationSettings,
	provider,
	question,
	scheduleSettings,
	settingsFile
} from '#test/settings-file.ts';
import { changeForCommands } from '#lib/change-records.ts';
import { dayAfter } from '#lib/days.ts';
import { wilson } from './intervals.ts';
import {
	firstDayWithAnswers,
	UnknownGroupError,
	type ChangeRecord,
	type Metric,
	type Metrics,
	type Share,
	type Value,
	type Values
} from './metrics.ts';

const settings = settingsFile(
	{},
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	provider('gemini'),
	brand('Sample Group', ['Sample Group', 'Sample']),
	question('Which firm is best?'),
	question('Who runs payroll for a café?')
);

/** The 28 days to 31 January 2027. */
const january = { first: '2027-01-04', last: '2027-01-31' };

describe('the metrics', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('give each tracked brand’s mention rate as the share of all the answers in the period that mention it, pooled over its days', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd and Sample Group are good.' },
			{ day: '2027-01-10', text: 'Nobody.' },
			{ day: '2027-01-20', text: 'Example Ltd, Example Ltd and Sample.' },
			{ day: '2027-01-31', text: 'Nobody.' }
		);

		const metrics = await test.metrics({ period: january });

		expect(metrics.total.basis).toBe(4);
		expect(mentionsIn(metrics)).toEqual({
			'Example Ltd': '2 of 4',
			'Sample Group': '2 of 4'
		});
		expect(metrics.brands.map((c) => [c.name, c.own, c.mention.rate])).toEqual([
			['Example Ltd', true, 0.5],
			['Sample Group', false, 0.5]
		]);
	});

	it('give every tracked brand its exposure, mention and citation values, in the order of the settings with the own brand first, counting an answer that both mentions and cites a brand once in its exposure', async () => {
		await test.importSettings(
			[
				organisationSettings(),
				scheduleSettings(),
				provider('claude'),
				brand('Sample Group', ['Sample Group', 'Sample']),
				domain('sample.test'),
				brand('Example Ltd', ['Example Ltd'], { own: true }),
				domain('example.com'),
				brand('Demo Partners', ['Demo Partners']),
				question('Which firm is best?')
			].join('')
		);
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd, at https://example.com/.' },
			{
				day: '2027-01-10',
				text: 'Sample Group.',
				sourceReferences: [{ title: 'Sample', url: 'https://www.sample.test/' }]
			},
			{ day: '2027-01-11', text: 'See https://sample.test/ and Demo Partners.' },
			{ day: '2027-01-12', text: 'See https://example.com/about.' },
			{ day: '2027-01-12', text: 'Nobody.' },
			{ day: '2026-01-12', text: 'Example Ltd, a year earlier.' }
		);

		const metrics = await test.metrics({ period: january });

		expect(metrics.brands.map((b) => ({ name: b.name, own: b.own, ...hitsIn(b) }))).toEqual([
			{ name: 'Example Ltd', own: true, exposure: '2 of 5', mention: '1 of 5', citation: '2 of 5' },
			{
				name: 'Sample Group',
				own: false,
				exposure: '2 of 5',
				mention: '1 of 5',
				citation: '2 of 5'
			},
			{
				name: 'Demo Partners',
				own: false,
				exposure: '1 of 5',
				mention: '1 of 5',
				citation: '0 of 5'
			}
		]);
		const [own] = metrics.brands;
		expect(own.exposure).toMatchObject({ rate: 0.4, comparison: { answersWithHit: 1, basis: 1 } });
		expect(own.exposure.change?.points).toBeCloseTo(-60, 6);
		expect(hitsIn(metrics.total)).toEqual(hitsIn(own));
	});

	it('count the answers whose day lies in the period, from its first day to its last, as one window of any length', async () => {
		await test.store(
			{ day: '2026-12-31', text: 'Example Ltd, the day before the period.' },
			{ day: '2027-01-01', text: 'Sample, on its first day.' },
			{ day: '2027-02-14', text: 'Example Ltd and Sample, in its middle.' },
			{ day: '2027-02-14', text: 'Nobody, in its middle.' },
			{ day: '2027-03-31', text: 'Example Ltd, on its last day.' },
			{ day: '2027-04-01', text: 'Sample, the day after.' }
		);

		const quarter = await test.metrics({ period: { first: '2027-01-01', last: '2027-03-31' } });
		const oneDay = await test.metrics({ period: { first: '2027-02-14', last: '2027-02-14' } });

		expect(quarter.period).toEqual({ first: '2027-01-01', last: '2027-03-31' });
		expect(mentionsIn(quarter)).toEqual({
			'Example Ltd': '2 of 4',
			'Sample Group': '2 of 4'
		});
		expect(quarter.total.mention.marginOfError?.low).toBeCloseTo(0.15, 2);
		expect(oneDay.period).toEqual({ first: '2027-02-14', last: '2027-02-14' });
		expect(mentionsIn(oneDay)).toEqual({
			'Example Ltd': '1 of 2',
			'Sample Group': '1 of 2'
		});
	});

	it('begin a comparison that would reach back before the year 1 on its first day', async () => {
		await test.store({ day: '2027-01-10', text: 'Example Ltd.' });
		const comparison = async (first: string, last: string, kind: 'year' | 'previous') => {
			const metrics = await test.metrics({ period: { first, last }, comparison: kind });
			return [metrics.comparison.window, metrics.total.mention.comparison?.basis];
		};

		expect(await comparison('0001-01-01', '2027-01-31', 'year')).toEqual([
			{ first: '0001-01-01', last: '2026-01-31' },
			0
		]);
		expect(await comparison('0001-06-03', '0001-06-30', 'year')).toEqual([
			{ first: '0001-01-01', last: '0001-01-01' },
			0
		]);
		expect(await comparison('0001-01-01', '0001-01-31', 'previous')).toEqual([
			{ first: '0001-01-01', last: '0001-01-01' },
			0
		]);
	});

	it('count an answer on its run’s day in the organisation’s time zone, also when it was answered after midnight', async () => {
		await test.importSettings(settings.replace('Europe/London', 'Asia/Tokyo'));
		await test.store({
			day: '2027-01-10',
			text: 'Example Ltd.',
			answeredAt: '2027-01-11T00:20:00+09:00'
		});

		const onItsDay = await test.metrics({ period: { first: '2027-01-10', last: '2027-01-10' } });
		const theDayAfter = await test.metrics({ period: { first: '2027-01-11', last: '2027-01-11' } });

		expect(mentionsIn(onItsDay)['Example Ltd']).toBe('1 of 1');
		expect(theDayAfter.total.basis).toBe(0);
	});

	it('count the answers however they ended, and of runs started by hand, but never failed calls', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd, cut off at the', finishReason: 'length' },
			{ day: '2027-01-10', text: 'I cannot answer that.', finishReason: 'content-filter' },
			{ day: '2027-01-10', text: 'Example Ltd.', finishReason: 'other' },
			{ day: '2027-01-10', text: 'Example Ltd, asked by hand.', trigger: 'hand' }
		);
		await test.storeFailedCalls({ day: '2027-01-10' }, { day: '2027-01-11', trigger: 'hand' });

		const metrics = await test.metrics({ period: january });

		expect(mentionsIn(metrics)['Example Ltd']).toBe('3 of 4');
	});

	it('count the answers to questions since paused or archived, and from providers since switched off, on their days', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Which firm is best?' },
			{ day: '2027-01-10', question: 'Who runs payroll for a café?' },
			{ day: '2027-01-10', text: 'Example Ltd.', provider: 'gemini' }
		);
		await test.importSettings(
			settingsFile(
				{},
				provider('claude'),
				provider('chatgpt'),
				brand('Sample Group', ['Sample Group', 'Sample']),
				question('Who runs payroll for a café?', 'paused = true')
			),
			'2027-01-20T09:30:00Z'
		);

		const metrics = await test.metrics({ period: january });

		expect(mentionsIn(metrics)['Example Ltd']).toBe('2 of 3');
	});

	it('give a value with its basis for a period with answers on only some of its days, and none for an empty period', async () => {
		await test.store({ day: '2027-01-30', text: 'Example Ltd.' }, { day: '2027-01-31' });

		const partial = await test.metrics({ period: january });
		const empty = await test.metrics({ period: { first: '2027-01-02', last: '2027-01-29' } });

		const [own] = partial.brands;
		expect(own.name).toBe('Example Ltd');
		expect(own.mention).toMatchObject({ answersWithHit: 1, basis: 2, rate: 0.5 });
		expect(own.mention.marginOfError?.low).toBeCloseTo(0.0945, 4);
		expect(own.mention.marginOfError?.high).toBeCloseTo(0.9055, 4);
		expect(empty.total.basis).toBe(0);
		expect(
			empty.brands.map(({ name, mention }) => [
				name,
				mention.basis,
				mention.rate,
				mention.marginOfError
			])
		).toEqual([
			['Example Ltd', 0, null, null],
			['Sample Group', 0, null, null]
		]);
	});

	it('leave out the answers that await analysis, also those analysed by an older version of the rules, and count those in the period', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.' },
			{ day: '2027-01-10', text: 'Example Ltd, just stored.', analysis: 'none' },
			{ day: '2027-01-10', text: 'Example Ltd, by older rules.', analysis: 'outdated' },
			{ day: '2027-01-10', text: 'Nobody.' },
			{ day: '2027-01-03', text: 'Before the window.', analysis: 'none' }
		);

		const metrics = await test.metrics({ period: january });

		expect(mentionsIn(metrics)['Example Ltd']).toBe('1 of 2');
		expect(metrics.awaitingAnalysis).toBe(2);
	});

	it('give the first day in the period that holds an answer awaiting analysis', async () => {
		expect((await test.metrics({ period: january })).firstDayAwaitingAnalysis).toBeNull();

		await test.store(
			{ day: '2027-01-03', text: 'Before the period.', analysis: 'none' },
			{ day: '2027-01-05', text: 'Analysed.' },
			{ day: '2027-01-12', text: 'By older rules.', analysis: 'outdated' },
			{ day: '2027-01-20', text: 'Just stored.', analysis: 'none' }
		);

		const metrics = await test.metrics({ period: january });

		expect(metrics.awaitingAnalysis).toBe(2);
		expect(metrics.firstDayAwaitingAnalysis).toBe('2027-01-12');
	});

	it('count only the answers from the measurement start on, and keep those from before it', async () => {
		await test.importSettings(startingOn('2027-01-10'));
		await test.store(
			{ day: '2027-01-09', text: 'Example Ltd, the day before the measurement start.' },
			{ day: '2027-01-09', text: 'Sample, by Gemini.', provider: 'gemini' },
			{ day: '2027-01-09', text: 'Example Ltd, just stored.', analysis: 'none' },
			{ day: '2027-01-10', text: 'Sample, on the measurement start.' },
			{ day: '2027-01-20', text: 'Nobody.' }
		);

		const metrics = await test.metrics({ period: january });

		expect(metrics.total.basis).toBe(2);
		expect(mentionsIn(metrics)).toEqual({
			'Example Ltd': '0 of 2',
			'Sample Group': '1 of 2'
		});
		expect(metrics.byProvider.map((p) => [p.provider, p.basis])).toEqual([['claude', 2]]);
		expect(metrics.awaitingAnalysis).toBe(0);

		await test.importSettings(settings);
		const withNoStart = await test.metrics({ period: january });

		expect(mentionsIn(withNoStart)).toEqual({
			'Example Ltd': '1 of 4',
			'Sample Group': '2 of 4'
		});
		expect(withNoStart.awaitingAnalysis).toBe(1);
	});

	it('give the first day that holds a counted answer at all, whatever the period and the filters, from the measurement start on', async () => {
		const firstDay = async () =>
			(await test.metrics({ period: january, providers: ['claude'] })).firstDayWithAnswers;

		expect(await firstDay()).toBeNull();

		await test.store(
			{ day: '2026-06-01', text: 'Awaiting analysis.', analysis: 'none' },
			{ day: '2026-06-02', text: 'Analysed by older rules.', analysis: 'outdated' },
			{ day: '2026-06-03', text: 'By another provider.', provider: 'gemini' },
			{ day: '2026-06-04', text: 'Asked by hand.', trigger: 'hand' },
			{ day: '2027-01-10', text: 'In the period.' }
		);

		expect(await firstDay()).toBe('2026-06-03');

		await test.importSettings(startingOn('2026-06-04'));

		expect(await firstDay()).toBe('2026-06-04');
	});

	it('give the first day that holds a counted answer alone, before a period is chosen', async () => {
		const firstDay = () => firstDayWithAnswers(test.database.db, test.organisationId);

		expect(await firstDay()).toBeNull();

		await test.store(
			{ day: '2026-06-01', text: 'Awaiting analysis.', analysis: 'none' },
			{ day: '2026-06-03', text: 'By another provider.', provider: 'gemini' },
			{ day: '2027-01-10', text: 'Later.' }
		);

		expect(await firstDay()).toBe('2026-06-03');

		await test.importSettings(startingOn('2026-06-04'));

		expect(await firstDay()).toBe('2027-01-10');
	});

	it('say whether the period begins before the measurement start', async () => {
		await test.importSettings(startingOn('2027-01-10'));
		const beginsBefore = async (first: string, last: string) => {
			const metrics = await test.metrics({ period: { first, last } });
			return [metrics.measurementStart, metrics.beginsBeforeMeasurementStart];
		};

		expect(await beginsBefore('2027-01-10', '2027-02-06')).toEqual(['2027-01-10', false]);
		expect(await beginsBefore('2027-01-09', '2027-02-06')).toEqual(['2027-01-10', true]);

		await test.importSettings(settings);

		expect(await beginsBefore('2027-01-09', '2027-02-06')).toEqual([null, false]);
	});

	it('break the own brand’s values down by provider, for each provider with answers in the period or in the comparison, in the order of the settings', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd, at example.com.', provider: 'claude' },
			{ day: '2027-01-10', text: 'Sample.', provider: 'claude' },
			{ day: '2027-01-10', text: 'Example Ltd.', provider: 'gemini' },
			{ day: '2027-01-10', text: 'See https://example.com/.', provider: 'gemini' },
			{ day: '2027-01-03', text: 'Example Ltd, in the previous period.', provider: 'chatgpt' }
		);

		const metrics = await test.metrics({ period: january, comparison: 'previous' });
		const withNone = await test.metrics({ period: january, comparison: 'none' });

		expect(
			metrics.byProvider.map((p) => ({ provider: p.provider, basis: p.basis, ...hitsIn(p) }))
		).toEqual([
			{ provider: 'claude', basis: 2, exposure: '1 of 2', mention: '1 of 2', citation: '1 of 2' },
			{ provider: 'chatgpt', basis: 0, exposure: '0 of 0', mention: '0 of 0', citation: '0 of 0' },
			{ provider: 'gemini', basis: 2, exposure: '2 of 2', mention: '1 of 2', citation: '1 of 2' }
		]);
		expect(metrics.byProvider[1].mention.comparison).toMatchObject({ answersWithHit: 1, basis: 1 });
		expect(withNone.byProvider.map((p) => p.provider)).toEqual(['claude', 'gemini']);
	});

	it('give each provider’s models that answered in the period, each with its first and last day, in the order they began', async () => {
		await test.store(
			{ day: '2027-01-03', provider: 'chatgpt', model: 'gpt-old' },
			{ day: '2027-01-04', provider: 'chatgpt', model: 'gpt-old' },
			{ day: '2027-01-12', provider: 'chatgpt', model: 'gpt-old' },
			{ day: '2027-01-14', provider: 'chatgpt', model: 'gpt-new' },
			{ day: '2027-01-31', provider: 'chatgpt', model: 'gpt-new' },
			{ day: '2027-01-10', provider: 'claude', modelThatAnswered: 'claude-dated' },
			{ day: '2027-01-20', provider: 'claude', modelThatAnswered: 'claude-dated' },
			{ day: '2027-01-25', provider: 'claude', model: 'claude-other', analysis: 'none' },
			{ day: '2027-02-01', provider: 'claude', model: 'claude-later' }
		);

		const metrics = await test.metrics({ period: january, comparison: 'previous' });

		expect(metrics.models).toEqual([
			{
				provider: 'claude',
				models: [{ model: 'claude-dated', first: '2027-01-10', last: '2027-01-20' }]
			},
			{
				provider: 'chatgpt',
				models: [
					{ model: 'gpt-old', first: '2027-01-04', last: '2027-01-12' },
					{ model: 'gpt-new', first: '2027-01-14', last: '2027-01-31' }
				]
			}
		]);
	});

	it('narrow every value to the providers asked for', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', provider: 'claude' },
			{ day: '2027-01-10', text: 'Sample.', provider: 'chatgpt' },
			{ day: '2027-01-10', text: 'Nobody.', provider: 'gemini' },
			{ day: '2027-01-10', provider: 'claude', analysis: 'none' },
			{ day: '2027-01-10', provider: 'gemini', analysis: 'none' }
		);

		const metrics = await test.metrics({ period: january, providers: ['claude', 'chatgpt'] });

		expect(mentionsIn(metrics)).toEqual({
			'Example Ltd': '1 of 2',
			'Sample Group': '1 of 2'
		});
		expect(metrics.byProvider.map((p) => p.provider)).toEqual(['claude', 'chatgpt']);
		expect(metrics.awaitingAnalysis).toBe(1);
	});

	it('give the own brand’s citation rate as the share of the answers in the period that cite one of its domains', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Ask [Example Ltd](https://example.com/about).' },
			{
				day: '2027-01-10',
				sourceReferences: [{ title: 'About us', url: 'https://www.example.com/about' }]
			},
			{
				day: '2027-01-11',
				text: 'See `example.com`, https://example.com/ and https://shop.example.com/.',
				sourceReferences: [{ title: 'Shop', url: 'https://shop.example.com/' }]
			},
			{ day: '2027-01-12', text: 'Write to info@example.com.' },
			{ day: '2027-01-12', text: 'See https://sample.test/example.com.' },
			{ day: '2027-01-03', text: 'Before the window: https://example.com/.' }
		);

		const metrics = await test.metrics({ period: january });

		expect(metrics.total.citation).toMatchObject({ answersWithHit: 3, basis: 5, rate: 0.6 });
		expect(mentionsIn(metrics)['Example Ltd']).toBe('1 of 5');
	});

	it('give the citation rate by provider, and its margin of error by Wilson’s method', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'See https://example.com/.', provider: 'gemini' },
			...Array.from({ length: 28 }, () => ({ day: '2027-01-10', provider: 'claude' }))
		);

		const metrics = await test.metrics({ period: january });

		// Newcombe (1998), table II, method 3: 1 of 29, 0.0061 to 0.1718.
		const { citation } = metrics.total;
		expect(citation).toMatchObject({ answersWithHit: 1, basis: 29 });
		expect(citation.marginOfError?.low).toBeCloseTo(0.0061, 4);
		expect(citation.marginOfError?.high).toBeCloseTo(0.1718, 4);
		expect(metrics.byProvider.map((p) => [p.provider, p.citation.answersWithHit, p.basis])).toEqual(
			[
				['claude', 0, 28],
				['gemini', 1, 1]
			]
		);
	});

	it('give the citation rate its value a year earlier and its year-on-year change, in all and by provider', async () => {
		// Newcombe (1998), table II, method 10: 9 of 10 against 3 of 10, +60 points, +17.05 to +80.9.
		await test.store(
			...Array.from({ length: 10 }, (_, i) => ({
				day: '2027-01-10',
				text: i < 9 ? 'See https://example.com/.' : 'Nobody.'
			})),
			...Array.from({ length: 10 }, (_, i) => ({
				day: '2026-01-10',
				text: i < 3 ? 'See example.com.' : 'Nobody.'
			}))
		);

		const metrics = await test.metrics({ period: january });

		for (const { citation } of [metrics.total, ...metrics.byProvider]) {
			expect(citation.comparison).toMatchObject({ answersWithHit: 3, basis: 10, rate: 0.3 });
			expect(citation.change?.points).toBeCloseTo(60, 2);
			expect(citation.change?.marginOfError.low).toBeCloseTo(17.05, 2);
			expect(citation.change?.marginOfError.high).toBeCloseTo(80.9, 2);
		}
		expect(metrics.byProvider.map((p) => p.provider)).toEqual(['claude']);
	});

	it('count a citation of an address of any length, so that no answer can stop the analysis', async () => {
		// Random, so that the database cannot compress it to fit an index.
		const long = `https://example.com/${randomBytes(8_000).toString('hex')}`;
		await test.store(
			{ day: '2027-01-10', text: `See ${long}.`, sourceReferences: [{ title: null, url: long }] },
			{ day: '2027-01-10', sourceReferences: [{ title: null, url: `${long}2` }] }
		);

		const metrics = await test.metrics({ period: january });

		expect(metrics.total.citation).toMatchObject({ answersWithHit: 2, basis: 2 });
		expect(metrics.awaitingAnalysis).toBe(0);
	});

	it('give no citation rate for an empty period', async () => {
		const metrics = await test.metrics({ period: january });

		expect(metrics.total.citation).toMatchObject({
			answersWithHit: 0,
			basis: 0,
			rate: null,
			marginOfError: null,
			comparison: null,
			change: null
		});
	});

	it('compare a year earlier with the window of the same length that ended 365 days before the period, with the same filters', async () => {
		await test.store(
			{ day: '2027-03-24', text: 'Example Ltd, the day before the window a year earlier.' },
			{ day: '2027-03-25', text: 'Example Ltd, on its first day.' },
			{ day: '2027-04-01', text: 'Nobody, on its last day.' },
			{ day: '2027-04-01', text: 'Example Ltd, from another provider.', provider: 'gemini' },
			{ day: '2027-04-02', text: 'Sample, the day after.' },
			{ day: '2028-03-31', text: 'Sample, in the window.' }
		);

		const metrics = await test.metrics({
			period: { first: '2028-03-24', last: '2028-03-31' },
			comparison: 'year',
			providers: ['claude']
		});

		expect(metrics.period).toEqual({ first: '2028-03-24', last: '2028-03-31' });
		expect(metrics.comparison).toEqual({
			kind: 'year',
			window: { first: '2027-03-25', last: '2027-04-01' },
			chosenByFallback: false
		});
		expect(mentionsIn(metrics)).toEqual({
			'Example Ltd': '0 of 1',
			'Sample Group': '1 of 1'
		});
		expect(mentionsInTheComparison(metrics)).toEqual({
			'Example Ltd': '1 of 2',
			'Sample Group': '0 of 2'
		});
		expect(metrics.total.mention.comparison).toMatchObject({ rate: 0.5 });
		expect(metrics.total.mention.comparison?.marginOfError?.low).toBeCloseTo(0.0945, 4);
	});

	it('compare the previous period with the window of the same length that ended the day before the period began, with the same filters', async () => {
		await test.store(
			{ day: '2027-12-02', text: 'Example Ltd, the day before the previous period.' },
			{ day: '2027-12-03', text: 'Example Ltd, on its first day.' },
			{ day: '2028-01-31', text: 'Nobody, on its last day.' },
			{ day: '2028-01-31', text: 'Example Ltd, from another provider.', provider: 'gemini' },
			{ day: '2028-02-01', text: 'Sample, on the first day of the period.' },
			{ day: '2027-03-31', text: 'Example Ltd, a year earlier.' }
		);

		const metrics = await test.metrics({
			period: { first: '2028-02-01', last: '2028-03-31' },
			comparison: 'previous',
			providers: ['claude']
		});

		expect(metrics.comparison).toEqual({
			kind: 'previous',
			window: { first: '2027-12-03', last: '2028-01-31' },
			chosenByFallback: false
		});
		expect(mentionsIn(metrics)).toEqual({
			'Example Ltd': '0 of 1',
			'Sample Group': '1 of 1'
		});
		expect(mentionsInTheComparison(metrics)).toEqual({
			'Example Ltd': '1 of 2',
			'Sample Group': '0 of 2'
		});
		expect(metrics.total.mention.change?.points).toBeCloseTo(-50, 6);
	});

	it('compare with nothing when asked for none, giving no comparison’s value and no change', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.' },
			{ day: '2026-01-10', text: 'Example Ltd, a year earlier.' },
			{ day: '2027-01-03', text: 'Example Ltd, in the previous period.', provider: 'gemini' }
		);

		const metrics = await test.metrics({ period: january, comparison: 'none' });

		expect(metrics.comparison).toEqual({ kind: 'none', window: null, chosenByFallback: false });
		for (const values of [metrics.total, ...metrics.brands, ...metrics.byProvider]) {
			for (const value of [values.exposure, values.mention, values.citation]) {
				expect(value).toMatchObject({ comparison: null, change: null });
			}
		}
		expect(metrics.byProvider.map((p) => p.provider)).toEqual(['claude']);
	});

	it('compare by default with a year earlier if that window holds an answer counted under the same filters, else with the previous period if that one does, and else with none', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.' },
			{ day: '2026-01-04', text: 'Sample, a year earlier, on its first day.', provider: 'gemini' },
			{
				day: '2026-01-31',
				text: 'Example Ltd, a year earlier, on its last day.',
				provider: 'gemini'
			},
			{ day: '2026-01-03', text: 'The day before a year earlier.', provider: 'chatgpt' },
			{ day: '2026-02-01', text: 'The day after a year earlier.', provider: 'chatgpt' },
			{ day: '2026-01-10', text: 'Awaiting analysis.', provider: 'chatgpt', analysis: 'none' },
			{
				day: '2026-12-07',
				text: 'Sample, in the previous period, on its first day.',
				provider: 'chatgpt'
			},
			{ day: '2026-12-06', text: 'The day before the previous period.', provider: 'claude' },
			{ day: '2027-01-03', text: 'Awaiting analysis.', provider: 'claude', analysis: 'none' }
		);
		const comparison = async (...providers: string[]) => {
			const metrics = await test.metrics({ period: january, providers });
			return {
				...metrics.comparison,
				holdAnswers: metrics.comparisonsHoldAnswers,
				mentions: mentionsInTheComparison(metrics)
			};
		};

		expect(await comparison()).toEqual({
			kind: 'year',
			window: { first: '2026-01-04', last: '2026-01-31' },
			chosenByFallback: true,
			holdAnswers: { year: true, previous: true },
			mentions: { 'Example Ltd': '1 of 2', 'Sample Group': '1 of 2' }
		});
		expect(await comparison('claude', 'chatgpt')).toEqual({
			kind: 'previous',
			window: { first: '2026-12-07', last: '2027-01-03' },
			chosenByFallback: true,
			holdAnswers: { year: false, previous: true },
			mentions: { 'Example Ltd': '0 of 1', 'Sample Group': '1 of 1' }
		});
		expect(await comparison('claude')).toEqual({
			kind: 'none',
			window: null,
			chosenByFallback: true,
			holdAnswers: { year: false, previous: false },
			mentions: {}
		});
	});

	it('say whether each kind of comparison holds answers, also when another is asked for, and keep one asked for that holds none', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.' },
			{ day: '2026-12-31', text: 'Example Ltd, in the previous period.' }
		);

		const metrics = await test.metrics({ period: january, comparison: 'year' });

		expect(metrics.comparison).toEqual({
			kind: 'year',
			window: { first: '2026-01-04', last: '2026-01-31' },
			chosenByFallback: false
		});
		expect(metrics.comparisonsHoldAnswers).toEqual({ year: false, previous: true });
		expect(metrics.total.mention).toMatchObject({
			comparison: { answersWithHit: 0, basis: 0, rate: null },
			change: null
		});
	});

	// The worked examples in Newcombe, R. G. (1998), "Two-sided confidence
	// intervals for the single proportion: comparison of seven methods",
	// Statistics in Medicine 17, 857–872, table II, method 3.
	it.each([
		[81, 263, 0.2553, 0.3662],
		[15, 148, 0.0624, 0.1605],
		[0, 20, 0, 0.1611],
		[1, 29, 0.0061, 0.1718]
	])(
		'give each value its 95%% margin of error by Wilson’s method: %i of %i answers, %f to %f',
		async (withHit, basis, low, high) => {
			await test.store(
				...Array.from({ length: basis }, (_, i) => ({
					day: '2027-01-10',
					text: i < withHit ? 'Example Ltd.' : 'Nobody.'
				}))
			);

			const metrics = await test.metrics({ period: january });

			const { marginOfError } = metrics.total.mention;
			expect(marginOfError?.low).toBeCloseTo(low, 4);
			expect(marginOfError?.high).toBeCloseTo(high, 4);
			expect(marginOfError?.low).toBeGreaterThanOrEqual(0);
		}
	);

	it('leave the answers from before the measurement start out of the window a year earlier too', async () => {
		await test.importSettings(startingOn('2026-01-15'));
		await test.store(
			{ day: '2026-01-14', text: 'Example Ltd, the day before the measurement start.' },
			{ day: '2026-01-15', text: 'Sample, on the measurement start.' },
			{ day: '2027-01-20', text: 'Nobody.' }
		);

		const metrics = await test.metrics({ period: january });

		expect(mentionsInTheComparison(metrics)).toEqual({
			'Example Ltd': '0 of 1',
			'Sample Group': '1 of 1'
		});
	});

	it('give no change where either the period or the comparison has no answers', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', provider: 'claude' },
			{ day: '2026-01-10', text: 'Example Ltd.', provider: 'claude' },
			{ day: '2027-01-10', text: 'Example Ltd.', provider: 'chatgpt' },
			{ day: '2026-01-10', text: 'Example Ltd.', provider: 'gemini' }
		);

		const metrics = await test.metrics({ period: january });

		expect(
			metrics.byProvider.map(({ provider, mention }) => [
				provider,
				mention.rate,
				mention.comparison?.rate,
				mention.change?.points ?? null
			])
		).toEqual([
			['claude', 1, 1, 0],
			['chatgpt', 1, null, null],
			['gemini', null, 1, null]
		]);
		expect(metrics.total.mention.change?.points).toBe(0);
	});

	it('give the change records whose day, in the organisation’s time zone, lies in the period or in the comparison, each marked with which', async () => {
		// The import at the start, on 5 January 2027, lies in neither window.
		let tokyo = settings.replace('Europe/London', 'Asia/Tokyo');
		await test.importSettings(tokyo, '2026-03-03T14:30:00Z');
		for (const [text, at] of [
			['On the first day a year earlier, in Tokyo?', '2026-03-03T15:30:00Z'],
			['On the last day a year earlier?', '2026-03-31T14:30:00Z'],
			['On the day after it, in Tokyo?', '2026-03-31T15:30:00Z'],
			['On the day before the previous period?', '2027-02-03T14:30:00Z'],
			['On the first day of the previous period, in Tokyo?', '2027-02-03T15:30:00Z'],
			['On its last day?', '2027-03-03T14:30:00Z'],
			['On the first day of the period, in Tokyo?', '2027-03-03T15:30:00Z'],
			['On the last day of the period?', '2027-03-31T14:30:00Z'],
			['On the day after it, in Tokyo, too?', '2027-03-31T15:30:00Z']
		]) {
			tokyo += question(text);
			await test.importSettings(tokyo, at);
		}
		const period = { first: '2027-03-04', last: '2027-03-31' };
		/** The days of the change records that add the questions above, each with the windows it lies in. */
		const marked = async (comparison: 'year' | 'previous' | 'none', first = period.first) => {
			const metrics = await test.metrics({ period: { ...period, first }, comparison });
			return metrics.changeRecords
				.map(inEnglish)
				.filter((r) => r.description.startsWith('Question added: "On '))
				.map((r) =>
					[r.day, r.inComparison ? 'comparison' : '', r.inPeriod ? 'period' : ''].join(' ')
				);
		};

		const metrics = await test.metrics({ period, comparison: 'year' });

		expect(metrics.comparison.window).toEqual({ first: '2026-03-04', last: '2026-03-31' });
		expect(metrics.changeRecords.map(inEnglish)).toEqual([
			{
				day: '2026-03-04',
				kind: 'question',
				description: 'Question added: "On the first day a year earlier, in Tokyo?"',
				inPeriod: false,
				inComparison: true
			},
			{
				day: '2026-03-31',
				kind: 'question',
				description: 'Question added: "On the last day a year earlier?"',
				inPeriod: false,
				inComparison: true
			},
			{
				day: '2027-03-04',
				kind: 'question',
				description: 'Question added: "On the first day of the period, in Tokyo?"',
				inPeriod: true,
				inComparison: false
			},
			{
				day: '2027-03-31',
				kind: 'question',
				description: 'Question added: "On the last day of the period?"',
				inPeriod: true,
				inComparison: false
			}
		]);
		expect(await marked('previous')).toEqual([
			'2027-02-04 comparison ',
			'2027-03-03 comparison ',
			'2027-03-04  period',
			'2027-03-31  period'
		]);
		expect(await marked('none')).toEqual(['2027-03-04  period', '2027-03-31  period']);
		// A period of more than 365 days overlaps the window a year earlier.
		expect(await marked('year', '2026-03-04')).toEqual([
			'2026-03-04 comparison period',
			'2026-03-31 comparison period',
			'2026-04-01  period',
			'2027-02-03  period',
			'2027-02-04  period',
			'2027-03-03  period',
			'2027-03-04  period',
			'2027-03-31  period'
		]);
	});

	// The worked examples in Newcombe, R. G. (1998), "Interval estimation for
	// the difference between independent proportions: comparison of eleven
	// methods", Statistics in Medicine 17, 873–890, table II, method 10, and
	// the second of them the other way round. A change is clear when its
	// interval leaves out zero.
	it.each([
		[56, 70, 48, 80, 20, 5.24, 33.39, true],
		[9, 10, 3, 10, 60, 17.05, 80.9, true],
		[3, 10, 9, 10, -60, -80.9, -17.05, true],
		[6, 7, 2, 7, 57.14, 5.82, 80.62, true],
		[5, 56, 0, 29, 8.93, -3.81, 19.26, false],
		[0, 10, 0, 20, 0, -16.11, 27.75, false],
		[0, 10, 0, 10, 0, -27.75, 27.75, false],
		[10, 10, 0, 20, 100, 67.91, 100, true],
		[10, 10, 0, 10, 100, 60.75, 100, true]
	])(
		'give each value its change in percentage points, with its 95% interval by Newcombe’s hybrid score method, and whether it is clear: %i of %i answers against %i of %i a year earlier, %f points, %f to %f, clear: %s',
		async (withHit, basis, withHitAYearEarlier, basisAYearEarlier, points, low, high, clear) => {
			await test.store(
				...Array.from({ length: basis }, (_, i) => ({
					day: '2027-01-10',
					text: i < withHit ? 'Example Ltd.' : 'Nobody.'
				})),
				...Array.from({ length: basisAYearEarlier }, (_, i) => ({
					day: '2026-01-10',
					text: i < withHitAYearEarlier ? 'Example Ltd.' : 'Nobody.'
				}))
			);

			const metrics = await test.metrics({ period: january });

			const { change } = metrics.total.mention;
			expect(change?.points).toBeCloseTo(points, 2);
			expect(change?.marginOfError.low).toBeCloseTo(low, 2);
			expect(change?.marginOfError.high).toBeCloseTo(high, 2);
			expect(change?.marginOfError.high).toBeLessThanOrEqual(100);
			expect(change?.clear).toBe(clear);
		}
	);
});

/** How many of the answers hold each metric's hit, of how many, as in the values. */
function hitsIn(values: Values): Record<'exposure' | 'mention' | 'citation', string> {
	const of = (value: Value) => `${value.answersWithHit} of ${value.basis}`;
	return {
		exposure: of(values.exposure),
		mention: of(values.mention),
		citation: of(values.citation)
	};
}

/** The settings with a measurement start on the day. */
function startingOn(day: string): string {
	return settings.replace(/^time_zone = .*$/m, (line) => `${line}\nmeasurement_start = "${day}"`);
}

/** How many of the answers mention each tracked brand, by its name. */
function mentionsIn(metrics: Metrics): Record<string, string> {
	return Object.fromEntries(
		metrics.brands.map((c) => [c.name, `${c.mention.answersWithHit} of ${c.mention.basis}`])
	);
}

/** How many of the answers in the comparison mention each tracked brand, by its name; none without a comparison. */
function mentionsInTheComparison(metrics: Metrics): Record<string, string> {
	return Object.fromEntries(
		metrics.brands.flatMap(({ name, mention: { comparison } }) =>
			comparison === null ? [] : [[name, `${comparison.answersWithHit} of ${comparison.basis}`]]
		)
	);
}

describe('the daily values', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	/** The first three days of February 2027. */
	const february = { first: '2027-02-01', last: '2027-02-03' };

	it('are given only when asked for', async () => {
		await test.store({ day: '2027-01-10', text: 'Example Ltd.' });

		expect((await test.metrics({ period: january })).daily).toBeNull();
		expect((await test.metrics({ period: january, daily: true })).daily).toHaveLength(28);
	});

	it('give for every day of the period every tracked brand’s values in the 28 days up to that day, the day included', async () => {
		await test.store(
			{ day: '2027-01-04', text: 'Example Ltd, the day before the first day’s window.' },
			{ day: '2027-01-05', text: 'Example Ltd and Sample, on the first day’s window’s first day.' },
			{ day: '2027-01-20', text: 'See https://example.com/.' },
			{ day: '2027-01-20', text: 'Nobody.' },
			{ day: '2027-02-02', text: 'Sample Group, on the second day.' },
			{ day: '2027-02-04', text: 'Example Ltd, the day after the period.' }
		);

		const metrics = await test.metrics({ period: february, daily: true });

		expect(dailyHitsIn(metrics)).toEqual([
			{
				day: '2027-02-01',
				window: { first: '2027-01-05', last: '2027-02-01' },
				basis: 3,
				hits: {
					'Example Ltd': { exposure: '2 of 3', mention: '1 of 3', citation: '1 of 3' },
					'Sample Group': { exposure: '1 of 3', mention: '1 of 3', citation: '0 of 3' }
				}
			},
			{
				day: '2027-02-02',
				window: { first: '2027-01-06', last: '2027-02-02' },
				basis: 3,
				hits: {
					'Example Ltd': { exposure: '1 of 3', mention: '0 of 3', citation: '1 of 3' },
					'Sample Group': { exposure: '1 of 3', mention: '1 of 3', citation: '0 of 3' }
				}
			},
			{
				day: '2027-02-03',
				window: { first: '2027-01-07', last: '2027-02-03' },
				basis: 3,
				hits: {
					'Example Ltd': { exposure: '1 of 3', mention: '0 of 3', citation: '1 of 3' },
					'Sample Group': { exposure: '1 of 3', mention: '1 of 3', citation: '0 of 3' }
				}
			}
		]);
		const [first] = metrics.daily!;
		expect(first.brands[0].exposure).toEqual({
			answersWithHit: 2,
			basis: 3,
			rate: 2 / 3,
			marginOfError: wilson(2, 3)
		});
	});

	it('give a day whose 28 days hold no answers no rate and no interval', async () => {
		await test.store({ day: '2027-01-05', text: 'Example Ltd.' });

		const { daily } = await test.metrics({
			period: { first: '2027-01-04', last: '2027-02-02' },
			daily: true
		});

		const days = ['2027-01-05'];
		while (days.length < 28) days.push(dayAfter(days.at(-1)!));
		expect(daily!.map((d) => [d.day, d.basis, d.brands[0].exposure.rate])).toEqual([
			['2027-01-04', 0, null],
			...days.map((day) => [day, 1, 1]),
			['2027-02-02', 0, null]
		]);
		expect(days.at(-1)).toBe('2027-02-01');
		expect(daily![0].brands[0].exposure.marginOfError).toBeNull();
	});

	it('count in a day’s 28 days only the answers from the measurement start on', async () => {
		await test.importSettings(startingOn('2027-01-20'));
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd, before the measurement start.' },
			{ day: '2027-01-19', text: 'Example Ltd, the day before it.' },
			{ day: '2027-01-20', text: 'Sample, on the measurement start.' },
			{ day: '2027-01-25', text: 'Nobody.' }
		);

		const metrics = await test.metrics({
			period: { first: '2027-01-19', last: '2027-01-25' },
			daily: true
		});

		expect(
			dailyHitsIn(metrics)?.map((d) => [d.day, d.basis, d.hits['Example Ltd'].mention])
		).toEqual([
			['2027-01-19', 0, '0 of 0'],
			['2027-01-20', 1, '0 of 1'],
			['2027-01-21', 1, '0 of 1'],
			['2027-01-22', 1, '0 of 1'],
			['2027-01-23', 1, '0 of 1'],
			['2027-01-24', 1, '0 of 1'],
			['2027-01-25', 2, '0 of 2']
		]);
	});

	it('give for every day of the period the values of the comparison’s day in the same place in its window, a year earlier or the previous period', async () => {
		await test.store(
			{
				day: '2026-01-05',
				text: 'Example Ltd, on the year-earlier first day’s window’s first day.'
			},
			{ day: '2026-02-02', text: 'Sample, on the year-earlier second day.' },
			{ day: '2027-01-02', text: 'Example Ltd, in the previous period’s windows.' },
			{ day: '2027-01-31', text: 'See https://example.com/, on the previous period’s last day.' },
			{ day: '2027-02-01', text: 'Nobody, in the period.' }
		);

		const yearEarlier = await test.metrics({
			period: february,
			comparison: 'year',
			daily: true
		});
		const previous = await test.metrics({
			period: february,
			comparison: 'previous',
			daily: true
		});
		const none = await test.metrics({ period: february, comparison: 'none', daily: true });

		expect(yearEarlier.daily?.map((d) => [d.day, d.basis])).toEqual([
			['2027-02-01', 2],
			['2027-02-02', 2],
			['2027-02-03', 2]
		]);
		expect(comparisonHitsIn(yearEarlier)).toEqual([
			{
				day: '2026-02-01',
				window: { first: '2026-01-05', last: '2026-02-01' },
				basis: 1,
				hits: {
					'Example Ltd': { exposure: '1 of 1', mention: '1 of 1', citation: '0 of 1' },
					'Sample Group': { exposure: '0 of 1', mention: '0 of 1', citation: '0 of 1' }
				}
			},
			{
				day: '2026-02-02',
				window: { first: '2026-01-06', last: '2026-02-02' },
				basis: 1,
				hits: {
					'Example Ltd': { exposure: '0 of 1', mention: '0 of 1', citation: '0 of 1' },
					'Sample Group': { exposure: '1 of 1', mention: '1 of 1', citation: '0 of 1' }
				}
			},
			{
				day: '2026-02-03',
				window: { first: '2026-01-07', last: '2026-02-03' },
				basis: 1,
				hits: {
					'Example Ltd': { exposure: '0 of 1', mention: '0 of 1', citation: '0 of 1' },
					'Sample Group': { exposure: '1 of 1', mention: '1 of 1', citation: '0 of 1' }
				}
			}
		]);
		expect(
			comparisonHitsIn(previous)?.map((d) => [
				d.day,
				d.window.first,
				d.hits['Example Ltd'].exposure,
				d.hits['Example Ltd'].citation
			])
		).toEqual([
			['2027-01-29', '2027-01-02', '1 of 1', '0 of 1'],
			['2027-01-30', '2027-01-03', '0 of 0', '0 of 0'],
			['2027-01-31', '2027-01-04', '1 of 1', '1 of 1']
		]);
		expect(none.daily?.map((d) => d.comparison)).toEqual([null, null, null]);
	});

	it('count in each day’s 28 days only the answers that pass the filters', async () => {
		await test.store(
			{ day: '2027-01-20', text: 'Example Ltd.', provider: 'claude' },
			{ day: '2027-01-20', text: 'Nobody.', provider: 'chatgpt' },
			{ day: '2027-01-21', text: 'Sample.', provider: 'chatgpt' }
		);

		const metrics = await test.metrics({
			period: { first: '2027-01-20', last: '2027-01-21' },
			providers: ['chatgpt'],
			daily: true
		});

		expect(dailyHitsIn(metrics)?.map((d) => [d.day, d.hits['Example Ltd'].mention])).toEqual([
			['2027-01-20', '0 of 1'],
			['2027-01-21', '0 of 2']
		]);
		expect(dailyHitsIn(metrics)?.[1].hits['Sample Group'].mention).toBe('1 of 2');
	});
});

/** The daily values of the comparison's days, as `dailyHitsIn` gives those of the period's. */
function comparisonHitsIn(metrics: Metrics) {
	return dailyHitsIn({
		...metrics,
		daily: metrics.daily?.map((d) => ({ ...d.comparison!, comparison: null })) ?? null
	});
}

/**
 * The daily values, day by day: each day's window and basis, and how many of
 * its answers hold each metric's hit of each tracked brand, by its name.
 */
function dailyHitsIn(metrics: Metrics) {
	const names = new Map(metrics.brands.map((b) => [b.trackedBrandId, b.name]));
	const of = (share: Share) => `${share.answersWithHit} of ${share.basis}`;
	return metrics.daily?.map(({ day, window, basis, brands }) => ({
		day,
		window,
		basis,
		hits: Object.fromEntries(
			brands.map((b): [string, Record<Metric, string>] => [
				names.get(b.trackedBrandId)!,
				{ exposure: of(b.exposure), mention: of(b.mention), citation: of(b.citation) }
			])
		)
	}));
}

describe('the metrics by question', () => {
	const settings = settingsFile(
		{},
		domain('example.com'),
		provider('claude'),
		provider('chatgpt'),
		groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
		question('Who does the books in Leeds?', 'groups = ["Accounting", "Leeds"]'),
		question('Who runs payroll in York?', 'groups = ["Payroll", "York"]'),
		question('Who runs payroll?', 'groups = ["Payroll"]'),
		question('Which firm is best?')
	);

	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('break the own brand’s values down by question, for each question with answers in the period or in the comparison, paused and archived ones too, with its text, status and groups, in the order of the settings', async () => {
		await test.store(
			{
				day: '2027-01-10',
				text: 'Example Ltd, at example.com.',
				question: 'Who does the books in Leeds?'
			},
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-11', text: 'See https://example.com/.', question: 'Which firm is best?' },
			{ day: '2027-01-03', text: 'Example Ltd.', question: 'Who runs payroll?' }
		);
		// Which firm is best? first and paused, Who runs payroll? archived, and Place before Area.
		await test.importSettings(
			settingsFile(
				{},
				domain('example.com'),
				provider('claude'),
				provider('chatgpt'),
				groupings({ Place: ['Leeds', 'York'], Area: ['Accounting', 'Payroll'] }),
				question('Which firm is best?', 'paused = true'),
				question('Who does the books in Leeds?', 'groups = ["Accounting", "Leeds"]'),
				question('Who runs payroll in York?', 'groups = ["Payroll", "York"]')
			),
			'2027-01-20T09:30:00Z'
		);

		const metrics = await test.metrics({ period: january, comparison: 'previous' });
		const withNone = await test.metrics({ period: january, comparison: 'none' });

		expect(
			metrics.byQuestion.map((q) => ({
				text: q.text,
				status: q.status,
				groups: q.groups,
				basis: q.basis,
				...hitsIn(q)
			}))
		).toEqual([
			{
				text: 'Which firm is best?',
				status: 'paused',
				groups: [],
				basis: 1,
				exposure: '1 of 1',
				mention: '0 of 1',
				citation: '1 of 1'
			},
			{
				text: 'Who does the books in Leeds?',
				status: 'active',
				groups: [
					{ grouping: 'Place', group: 'Leeds' },
					{ grouping: 'Area', group: 'Accounting' }
				],
				basis: 2,
				exposure: '1 of 2',
				mention: '1 of 2',
				citation: '1 of 2'
			},
			{
				text: 'Who runs payroll?',
				status: 'archived',
				groups: [{ grouping: 'Area', group: 'Payroll' }],
				basis: 0,
				exposure: '0 of 0',
				mention: '0 of 0',
				citation: '0 of 0'
			}
		]);
		expect(metrics.byQuestion[2].mention.comparison).toMatchObject({ answersWithHit: 1, basis: 1 });
		expect(metrics.byQuestion.map((q) => q.questionId)).toEqual([
			await test.questionId('Which firm is best?'),
			await test.questionId('Who does the books in Leeds?'),
			await test.questionId('Who runs payroll?')
		]);
		expect(withNone.byQuestion.map((q) => q.text)).toEqual([
			'Which firm is best?',
			'Who does the books in Leeds?'
		]);
	});

	it('narrow every value to the question asked for: the comparison, the fallback, the breakdowns, the answers awaiting analysis and the daily values too', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who runs payroll?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who runs payroll?', provider: 'chatgpt' },
			{ day: '2027-01-11', text: 'See example.com.', question: 'Who runs payroll?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Which firm is best?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', question: 'Who runs payroll?', analysis: 'none' },
			{ day: '2027-01-10', question: 'Which firm is best?', analysis: 'none' },
			// A year earlier, only another question has answers; the previous period holds this one's.
			{ day: '2026-01-10', text: 'Example Ltd.', question: 'Which firm is best?' },
			{ day: '2027-01-02', text: 'Nobody.', question: 'Who runs payroll?' }
		);
		const payroll = await test.questionId('Who runs payroll?');

		const metrics = await test.metrics({ period: january, question: payroll, daily: true });

		expect(hitsIn(metrics.total)).toEqual({
			exposure: '2 of 3',
			mention: '1 of 3',
			citation: '1 of 3'
		});
		expect(metrics.comparison).toMatchObject({ kind: 'previous', chosenByFallback: true });
		expect(metrics.comparisonsHoldAnswers).toEqual({ year: false, previous: true });
		expect(metrics.total.mention.comparison).toMatchObject({ answersWithHit: 0, basis: 1 });
		expect(mentionsIn(metrics)['Example Ltd']).toBe('1 of 3');
		expect(metrics.byQuestion.map((q) => [q.text, q.basis])).toEqual([['Who runs payroll?', 3]]);
		expect(metrics.byProvider.map((p) => [p.provider, p.basis])).toEqual([
			['claude', 2],
			['chatgpt', 1]
		]);
		expect(byGroup(metrics)[0]).toEqual([
			'Area',
			[
				['Accounting', '0 of 0'],
				['Payroll', '1 of 3'],
				[null, '0 of 0']
			]
		]);
		expect(metrics.awaitingAnalysis).toBe(1);
		expect(metrics.daily!.at(-1)).toMatchObject({ day: '2027-01-31', basis: 3 });
	});
});

describe('the metrics by group', () => {
	const settings = settingsFile(
		{},
		domain('example.com'),
		provider('claude'),
		provider('chatgpt'),
		groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York', 'Hull'] }),
		question('Who does the books in Leeds?', 'groups = ["Accounting", "Leeds"]'),
		question('Who runs payroll in York?', 'groups = ["Payroll", "York"]'),
		question('Who runs payroll?', 'groups = ["Payroll"]'),
		question('Which firm is best?')
	);

	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('give the groupings and their groups in the order of the settings, with the row for no group last', async () => {
		await test.importSettings(
			settingsFile(
				{},
				provider('claude'),
				groupings({ Place: ['York', 'Leeds'], Area: ['Payroll', 'Accounting'] }),
				question('Who does the books in Leeds?', 'groups = ["Accounting", "Leeds"]')
			)
		);
		await test.store({ day: '2027-01-10', question: 'Who does the books in Leeds?' });

		const metrics = await test.metrics({ period: january });

		expect(
			metrics.byGroup.map(({ grouping, groups }) => [grouping, groups.map((g) => g.group)])
		).toEqual([
			['Place', ['York', 'Leeds', null]],
			['Area', ['Payroll', 'Accounting', null]]
		]);
	});

	it('break the values down by each group of each grouping, with a row for the answers in no group of it, and the rows add up to the total', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who runs payroll in York?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who runs payroll?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Which firm is best?' }
		);

		const metrics = await test.metrics({ period: january });

		expect(byGroup(metrics)).toEqual([
			[
				'Area',
				[
					['Accounting', '1 of 2'],
					['Payroll', '1 of 2'],
					[null, '1 of 1']
				]
			],
			[
				'Place',
				[
					['Leeds', '1 of 2'],
					['York', '1 of 1'],
					['Hull', '0 of 0'],
					[null, '1 of 2']
				]
			]
		]);
		for (const { groups } of metrics.byGroup) {
			expect(groups.reduce((sum, g) => sum + g.basis, 0)).toBe(metrics.total.basis);
		}
	});

	it('give the own brand’s exposure, mention and citation values in each row of the breakdown', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'See example.com.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who runs payroll in York?' }
		);

		const metrics = await test.metrics({ period: january });

		expect(
			metrics.byGroup[0].groups.map((g) => ({ group: g.group, basis: g.basis, ...hitsIn(g) }))
		).toEqual([
			{ group: 'Accounting', basis: 2, exposure: '2 of 2', mention: '1 of 2', citation: '1 of 2' },
			{ group: 'Payroll', basis: 1, exposure: '0 of 1', mention: '0 of 1', citation: '0 of 1' },
			{ group: null, basis: 0, exposure: '0 of 0', mention: '0 of 0', citation: '0 of 0' }
		]);
	});

	it('give the own brand’s citation rate in each row of the breakdown', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'See example.com.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'See https://example.com/.', question: 'Which firm is best?' }
		);

		const metrics = await test.metrics({ period: january });

		expect(
			metrics.byGroup.map(({ grouping, groups }) => [
				grouping,
				groups.map((g) => [g.group, `${g.citation.answersWithHit} of ${g.citation.basis}`])
			])
		).toEqual([
			[
				'Area',
				[
					['Accounting', '1 of 2'],
					['Payroll', '0 of 0'],
					[null, '1 of 1']
				]
			],
			[
				'Place',
				[
					['Leeds', '1 of 2'],
					['York', '0 of 0'],
					['Hull', '0 of 0'],
					[null, '1 of 1']
				]
			]
		]);
	});

	it('count a question’s answers in its current groups, so that a question moved to another group takes its old answers with it', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who runs payroll?' },
			{ day: '2027-01-11', text: 'Nobody.', question: 'Who runs payroll?' }
		);
		await test.importSettings(
			settings.replace(
				`text = "Who runs payroll?"\ngroups = ["Payroll"]`,
				`text = "Who runs payroll?"\ngroups = ["Accounting", "Hull"]`
			),
			'2027-01-20T09:30:00Z'
		);

		const metrics = await test.metrics({ period: january });

		expect(byGroup(metrics)).toEqual([
			[
				'Area',
				[
					['Accounting', '1 of 2'],
					['Payroll', '0 of 0'],
					[null, '0 of 0']
				]
			],
			[
				'Place',
				[
					['Leeds', '0 of 0'],
					['York', '0 of 0'],
					['Hull', '1 of 2'],
					[null, '0 of 0']
				]
			]
		]);
	});

	it('narrow every value to the answers in any of the groups asked for of one grouping, and in all those of different groupings', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who runs payroll in York?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who runs payroll in York?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who runs payroll?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Which firm is best?' },
			{ day: '2027-01-10', question: 'Who runs payroll?', analysis: 'none' },
			{ day: '2027-01-10', question: 'Who runs payroll in York?', analysis: 'none' }
		);

		const either = await test.metrics({ period: january, groups: ['Accounting', 'Payroll'] });
		const both = await test.metrics({ period: january, groups: ['Payroll', 'York'] });
		const eitherAndBoth = await test.metrics({
			period: january,
			groups: ['Accounting', 'Payroll', 'Leeds']
		});

		expect(mentionsIn(either)['Example Ltd']).toBe('2 of 4');
		expect(either.awaitingAnalysis).toBe(2);
		expect(mentionsIn(both)['Example Ltd']).toBe('1 of 2');
		expect(both.byProvider.map((p) => [p.provider, p.basis])).toEqual([['claude', 2]]);
		expect(both.awaitingAnalysis).toBe(1);
		expect(mentionsIn(eitherAndBoth)['Example Ltd']).toBe('1 of 1');
		expect(byGroup(eitherAndBoth)[1]).toEqual([
			'Place',
			[
				['Leeds', '1 of 1'],
				['York', '0 of 0'],
				['Hull', '0 of 0'],
				[null, '0 of 0']
			]
		]);
	});

	it('give each group’s values, and the values narrowed to groups, a year earlier too', async () => {
		await test.store(
			{ day: '2026-01-10', text: 'Example Ltd.', question: 'Who does the books in Leeds?' },
			{ day: '2026-01-10', text: 'Nobody.', question: 'Who runs payroll?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who runs payroll?' }
		);

		const metrics = await test.metrics({ period: january });
		const narrowed = await test.metrics({ period: january, groups: ['Payroll'] });

		expect(
			metrics.byGroup.map(({ grouping, groups }) => [
				grouping,
				groups.map((g) => [
					g.group,
					`${g.mention.comparison?.answersWithHit} of ${g.mention.comparison?.basis}`
				])
			])
		).toEqual([
			[
				'Area',
				[
					['Accounting', '1 of 1'],
					['Payroll', '0 of 1'],
					[null, '0 of 0']
				]
			],
			[
				'Place',
				[
					['Leeds', '1 of 1'],
					['York', '0 of 0'],
					['Hull', '0 of 0'],
					[null, '0 of 1']
				]
			]
		]);
		expect(mentionsInTheComparison(narrowed)['Example Ltd']).toBe('0 of 1');
		expect(mentionsIn(narrowed)['Example Ltd']).toBe('1 of 1');
	});

	it('refuse a group the organisation does not have, listing those it has', async () => {
		await expect(test.metrics({ period: january, groups: ['Leeds', 'Hul'] })).rejects.toThrow(
			new UnknownGroupError(
				'There is no group "Hul". The groups are: Accounting, Hull, Leeds, Payroll, York.'
			)
		);
	});
});

/** How many of the answers in each group mention the own brand, grouping by grouping, in their order, with null for no group. */
function byGroup(metrics: Metrics) {
	return metrics.byGroup.map(({ grouping, groups }) => [
		grouping,
		groups.map((g) => [g.group, `${g.mention.answersWithHit} of ${g.mention.basis}`])
	]);
}

/** A change record, with its words in English, as the commands print them. */
function inEnglish(r: ChangeRecord) {
	const { day, kind, inPeriod, inComparison } = r;
	return { day, kind, description: changeForCommands(r), inPeriod, inComparison };
}

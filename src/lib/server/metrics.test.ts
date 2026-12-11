import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMetricsTest, type MetricsTest } from '#test/metrics.ts';
import {
	company,
	domain,
	groupings,
	provider,
	question,
	settingsFile
} from '#test/settings-file.ts';
import { UnknownGroupError, type Metrics, type Values } from './metrics.ts';

const settings = settingsFile(
	{},
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	provider('gemini'),
	company('Sample Group', ['Sample Group', 'Sample']),
	question('Which firm is best?'),
	question('Who runs payroll for a café?')
);

describe('the metrics', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('give each tracked company’s mention rate as the share of all the answers in the window that mention it, pooled over its days', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd and Sample Group are good.' },
			{ day: '2027-01-10', text: 'Nobody.' },
			{ day: '2027-01-20', text: 'Example Ltd, Example Ltd and Sample.' },
			{ day: '2027-01-31', text: 'Nobody.' }
		);

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(metrics.total.basis).toBe(4);
		expect(mentionsIn(metrics.total)).toEqual({
			'Example Ltd': '2 of 4',
			'Sample Group': '2 of 4'
		});
		expect(metrics.total.mentionRates.map((c) => [c.name, c.own, c.rate])).toEqual([
			['Example Ltd', true, 0.5],
			['Sample Group', false, 0.5]
		]);
	});

	it('count the answers in a window that ends with the day and holds 28 days, or as many as asked for', async () => {
		await test.store(
			{ day: '2027-01-03', text: 'Example Ltd, the day before the window.' },
			{ day: '2027-01-04', text: 'Sample, on its first day.' },
			{ day: '2027-01-24', text: 'Nobody, on the first day of a window of 8 days.' },
			{ day: '2027-01-31', text: 'Example Ltd, on its last day.' },
			{ day: '2027-02-01', text: 'Sample, the day after.' }
		);

		const metrics = await test.metrics({ day: '2027-01-31' });
		const shorter = await test.metrics({ day: '2027-01-31', windowLength: 8 });

		expect(metrics.window).toEqual({ first: '2027-01-04', last: '2027-01-31' });
		expect(mentionsIn(metrics.total)).toEqual({
			'Example Ltd': '1 of 3',
			'Sample Group': '1 of 3'
		});
		expect(shorter.window).toEqual({ first: '2027-01-24', last: '2027-01-31' });
		expect(mentionsIn(shorter.total)).toEqual({
			'Example Ltd': '1 of 2',
			'Sample Group': '0 of 2'
		});
	});

	it('begin a window that would reach back before the year 1 on its first day', async () => {
		await test.store({ day: '2027-01-10', text: 'Example Ltd.' });

		const metrics = await test.metrics({ day: '2027-01-31', windowLength: 1e9 });

		expect(metrics.window).toEqual({ first: '0001-01-01', last: '2027-01-31' });
		expect(metrics.total.basis).toBe(1);
	});

	it('count an answer on its run’s day in the organisation’s time zone, also when it was answered after midnight', async () => {
		await test.importSettings(settings.replace('Europe/London', 'Asia/Tokyo'));
		await test.store({
			day: '2027-01-10',
			text: 'Example Ltd.',
			answeredAt: '2027-01-11T00:20:00+09:00'
		});

		const onItsDay = await test.metrics({ day: '2027-01-10', windowLength: 1 });
		const theDayAfter = await test.metrics({ day: '2027-01-11', windowLength: 1 });

		expect(mentionsIn(onItsDay.total)['Example Ltd']).toBe('1 of 1');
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

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(mentionsIn(metrics.total)['Example Ltd']).toBe('3 of 4');
	});

	it('count the answers to questions since paused or deleted, and from providers since switched off, on their days', async () => {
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
				company('Sample Group', ['Sample Group', 'Sample']),
				question('Who runs payroll for a café?', 'paused = true')
			),
			'2027-01-20T09:30:00Z'
		);

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(mentionsIn(metrics.total)['Example Ltd']).toBe('2 of 3');
	});

	it('give a value with its basis for a window with answers on only some of its days, and none for an empty window', async () => {
		await test.store({ day: '2027-01-30', text: 'Example Ltd.' }, { day: '2027-01-31' });

		const partial = await test.metrics({ day: '2027-01-31' });
		const empty = await test.metrics({ day: '2027-01-29' });

		const [own] = partial.total.mentionRates;
		expect(own).toMatchObject({ name: 'Example Ltd', answersWithHit: 1, basis: 2, rate: 0.5 });
		expect(own.marginOfError?.low).toBeCloseTo(0.0945, 4);
		expect(own.marginOfError?.high).toBeCloseTo(0.9055, 4);
		expect(empty.total.basis).toBe(0);
		expect(empty.total.mentionRates).toEqual([
			expect.objectContaining({ name: 'Example Ltd', basis: 0, rate: null, marginOfError: null }),
			expect.objectContaining({ name: 'Sample Group', basis: 0, rate: null, marginOfError: null })
		]);
	});

	it('leave out the answers that await analysis, also those analysed by an older version of the rules, and count those in the window', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.' },
			{ day: '2027-01-10', text: 'Example Ltd, just stored.', analysis: 'none' },
			{ day: '2027-01-10', text: 'Example Ltd, by older rules.', analysis: 'outdated' },
			{ day: '2027-01-10', text: 'Nobody.' },
			{ day: '2027-01-03', text: 'Before the window.', analysis: 'none' }
		);

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(mentionsIn(metrics.total)['Example Ltd']).toBe('1 of 2');
		expect(metrics.awaitingAnalysis).toBe(2);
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

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(metrics.total.basis).toBe(2);
		expect(mentionsIn(metrics.total)).toEqual({
			'Example Ltd': '0 of 2',
			'Sample Group': '1 of 2'
		});
		expect(metrics.byProvider.map((p) => [p.provider, p.basis])).toEqual([['claude', 2]]);
		expect(metrics.awaitingAnalysis).toBe(0);

		await test.importSettings(settings);
		const withNoStart = await test.metrics({ day: '2027-01-31' });

		expect(mentionsIn(withNoStart.total)).toEqual({
			'Example Ltd': '1 of 4',
			'Sample Group': '2 of 4'
		});
		expect(withNoStart.awaitingAnalysis).toBe(1);
	});

	it('say whether the window begins before the measurement start', async () => {
		await test.importSettings(startingOn('2027-01-10'));
		const beginsBefore = async (day: string, windowLength?: number) => {
			const metrics = await test.metrics({ day, windowLength });
			return [metrics.measurementStart, metrics.beginsBeforeMeasurementStart];
		};

		expect(await beginsBefore('2027-02-06')).toEqual(['2027-01-10', false]);
		expect(await beginsBefore('2027-02-05')).toEqual(['2027-01-10', true]);
		expect(await beginsBefore('2027-01-10', 1)).toEqual(['2027-01-10', false]);
		expect(await beginsBefore('2027-01-09', 1)).toEqual(['2027-01-10', true]);

		await test.importSettings(settings);

		expect(await beginsBefore('2027-02-05')).toEqual([null, false]);
	});

	it('break the values down by provider, for each provider with answers in the window', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', provider: 'claude' },
			{ day: '2027-01-10', text: 'Sample.', provider: 'claude' },
			{ day: '2027-01-10', text: 'Example Ltd.', provider: 'gemini' },
			{ day: '2027-01-03', text: 'Before the window.', provider: 'chatgpt' }
		);

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(
			metrics.byProvider.map((p) => ({ provider: p.provider, basis: p.basis, ...mentionsIn(p) }))
		).toEqual([
			{ provider: 'claude', basis: 2, 'Example Ltd': '1 of 2', 'Sample Group': '1 of 2' },
			{ provider: 'gemini', basis: 1, 'Example Ltd': '1 of 1', 'Sample Group': '0 of 1' }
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

		const metrics = await test.metrics({ day: '2027-01-31', providers: ['claude', 'chatgpt'] });

		expect(mentionsIn(metrics.total)).toEqual({
			'Example Ltd': '1 of 2',
			'Sample Group': '1 of 2'
		});
		expect(metrics.byProvider.map((p) => p.provider)).toEqual(['chatgpt', 'claude']);
		expect(metrics.awaitingAnalysis).toBe(1);
	});

	it('give the own company’s citation rate as the share of the answers in the window that cite one of its domains', async () => {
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

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(metrics.total.citationRate).toMatchObject({ answersWithHit: 3, basis: 5, rate: 0.6 });
		expect(mentionsIn(metrics.total)['Example Ltd']).toBe('1 of 5');
	});

	it('give the citation rate by provider, and its margin of error by Wilson’s method', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'See https://example.com/.', provider: 'gemini' },
			...Array.from({ length: 28 }, () => ({ day: '2027-01-10', provider: 'claude' }))
		);

		const metrics = await test.metrics({ day: '2027-01-31' });

		// Newcombe (1998), table II, method 3: 1 of 29, 0.0061 to 0.1718.
		const { citationRate } = metrics.total;
		expect(citationRate).toMatchObject({ answersWithHit: 1, basis: 29 });
		expect(citationRate.marginOfError?.low).toBeCloseTo(0.0061, 4);
		expect(citationRate.marginOfError?.high).toBeCloseTo(0.1718, 4);
		expect(
			metrics.byProvider.map((p) => [p.provider, p.citationRate.answersWithHit, p.basis])
		).toEqual([
			['claude', 0, 28],
			['gemini', 1, 1]
		]);
	});

	it('give no citation rate for an empty window', async () => {
		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(metrics.total.citationRate).toEqual({
			answersWithHit: 0,
			basis: 0,
			rate: null,
			marginOfError: null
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

			const metrics = await test.metrics({ day: '2027-01-31' });

			const { marginOfError } = metrics.total.mentionRates[0];
			expect(marginOfError?.low).toBeCloseTo(low, 4);
			expect(marginOfError?.high).toBeCloseTo(high, 4);
			expect(marginOfError?.low).toBeGreaterThanOrEqual(0);
		}
	);
});

/** The settings with a measurement start on the day. */
function startingOn(day: string): string {
	return settings.replace(/^time_zone = .*$/m, (line) => `${line}\nmeasurement_start = "${day}"`);
}

/** How many of the answers mention each tracked company, by its name. */
function mentionsIn(values: Values): Record<string, string> {
	return Object.fromEntries(
		values.mentionRates.map((c) => [c.name, `${c.answersWithHit} of ${c.basis}`])
	);
}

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

	it('break the values down by each group of each grouping, with a row for the answers in no group of it, and the rows add up to the total', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Who runs payroll in York?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who runs payroll?' },
			{ day: '2027-01-10', text: 'Example Ltd.', question: 'Which firm is best?' }
		);

		const metrics = await test.metrics({ day: '2027-01-31' });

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
					['Hull', '0 of 0'],
					['Leeds', '1 of 2'],
					['York', '1 of 1'],
					[null, '1 of 2']
				]
			]
		]);
		for (const { groups } of metrics.byGroup) {
			expect(groups.reduce((sum, g) => sum + g.basis, 0)).toBe(metrics.total.basis);
		}
	});

	it('give the own company’s citation rate in each row of the breakdown', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'See example.com.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'Nobody.', question: 'Who does the books in Leeds?' },
			{ day: '2027-01-10', text: 'See https://example.com/.', question: 'Which firm is best?' }
		);

		const metrics = await test.metrics({ day: '2027-01-31' });

		expect(
			metrics.byGroup.map(({ grouping, groups }) => [
				grouping,
				groups.map((g) => [g.group, `${g.citationRate.answersWithHit} of ${g.citationRate.basis}`])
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
					['Hull', '0 of 0'],
					['Leeds', '1 of 2'],
					['York', '0 of 0'],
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

		const metrics = await test.metrics({ day: '2027-01-31' });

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
					['Hull', '1 of 2'],
					['Leeds', '0 of 0'],
					['York', '0 of 0'],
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

		const either = await test.metrics({ day: '2027-01-31', groups: ['Accounting', 'Payroll'] });
		const both = await test.metrics({ day: '2027-01-31', groups: ['Payroll', 'York'] });
		const eitherAndBoth = await test.metrics({
			day: '2027-01-31',
			groups: ['Accounting', 'Payroll', 'Leeds']
		});

		expect(mentionsIn(either.total)['Example Ltd']).toBe('2 of 4');
		expect(either.awaitingAnalysis).toBe(2);
		expect(mentionsIn(both.total)['Example Ltd']).toBe('1 of 2');
		expect(both.byProvider.map((p) => [p.provider, p.basis])).toEqual([['claude', 2]]);
		expect(both.awaitingAnalysis).toBe(1);
		expect(mentionsIn(eitherAndBoth.total)['Example Ltd']).toBe('1 of 1');
		expect(byGroup(eitherAndBoth)[1]).toEqual([
			'Place',
			[
				['Hull', '0 of 0'],
				['Leeds', '1 of 1'],
				['York', '0 of 0'],
				[null, '0 of 0']
			]
		]);
	});

	it('refuse a group the organisation does not have, listing those it has', async () => {
		await expect(test.metrics({ day: '2027-01-31', groups: ['Leeds', 'Hul'] })).rejects.toThrow(
			new UnknownGroupError(
				'There is no group "Hul". The groups are: Accounting, Hull, Leeds, Payroll, York.'
			)
		);
	});
});

/** How many of the answers in each group mention the own company, grouping by grouping, in their order, with null for no group. */
function byGroup(metrics: Metrics) {
	return metrics.byGroup.map(({ grouping, groups }) => [
		grouping,
		groups.map((g) => [g.group, mentionsIn(g)['Example Ltd']])
	]);
}

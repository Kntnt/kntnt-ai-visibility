import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMetricsTest, type MetricsTest } from '#test/metrics.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import { eq } from 'drizzle-orm';
import { question as questionTable } from './db/schema.ts';
import {
	UnknownGroupError,
	type AnswersBehind,
	type Figure,
	type HitBehind,
	type Metric,
	type Row
} from './metrics.ts';

// The answers behind a figure, from the second function of the metrics module:
// the number of them, which equals the figure, and a page of them, newest
// first, each with what it was asked with and the hits it holds.

const settings = settingsFile(
	{},
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	brand('Sample Group', ['Sample Group', 'Sample']),
	domain('sample.test'),
	groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
	question('Who does the books in Leeds?', 'groups = ["Accounting", "Leeds"]'),
	question('Who runs payroll?', 'groups = ["Payroll"]'),
	question('Which firm is best?')
);

/** The 28 days to 31 January 2027. */
const january = { first: '2027-01-04', last: '2027-01-31' };

/** The three metrics. */
const everyMetric: Metric[] = ['exposure', 'mention', 'citation'];

/** The texts of the answers, in the order given. */
const textsOf = ({ answers }: AnswersBehind) => answers.map((a) => a.text);

/** Any id, as a domain's in a citation. */
const anId = expect.any(String) as string;

describe('the answers behind a figure', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('give the answers in the period that hold the metric’s hit of the brand, newest first by day and time, and as many as the figure', async () => {
		await test.store(
			{ day: '2027-01-10', askedAt: '2027-01-10T06:05:00Z', text: 'Example Ltd, early.' },
			{ day: '2027-01-10', askedAt: '2027-01-10T06:20:00Z', text: 'Example Ltd, later.' },
			{ day: '2027-01-10', text: 'Nobody.' },
			{ day: '2027-01-20', askedAt: '2027-01-20T06:00:00Z', text: 'Example Ltd and Sample.' },
			{ day: '2027-01-12', askedAt: '2027-01-12T23:30:00Z', text: 'Example Ltd, at night.' },
			{ day: '2027-01-14', text: 'See https://example.com/.' },
			{ day: '2026-12-31', text: 'Example Ltd, before the period.' },
			{ day: '2027-01-15', text: 'Example Ltd, awaiting analysis.', analysis: 'none' }
		);
		const metrics = await test.metrics({ period: january });
		const [own] = metrics.brands;

		const answers = await test.answers({
			period: january,
			figure: { metric: 'mention', trackedBrandId: own.trackedBrandId },
			page: 1
		});

		expect(answers.count).toBe(4);
		expect(answers.count).toBe(own.mention.answersWithHit);
		expect(textsOf(answers)).toEqual([
			'Example Ltd and Sample.',
			'Example Ltd, at night.',
			'Example Ltd, later.',
			'Example Ltd, early.'
		]);
	});

	it('give, for each metric and each tracked brand, and for the basis, as many answers as the figure, and exactly those', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd, at https://example.com/.' },
			{ day: '2027-01-11', text: 'Example Ltd and Sample Group.' },
			{
				day: '2027-01-12',
				text: 'Sample.',
				sourceReferences: [{ title: 'Sample', url: 'https://www.sample.test/' }]
			},
			{ day: '2027-01-13', text: 'See https://example.com/ and https://sample.test/.' },
			{ day: '2027-01-14', text: 'Nobody.' },
			{ day: '2027-01-15', text: 'Nobody, by hand.', trigger: 'hand' },
			{ day: '2026-01-14', text: 'Example Ltd, a year earlier.' }
		);
		const metrics = await test.metrics({ period: january });
		const [own, sample] = metrics.brands;
		const textsBehind = async (figure: Figure) =>
			textsOf(await test.answers({ period: january, figure, page: 1 })).sort();

		expect(await textsBehind({ metric: 'exposure', trackedBrandId: own.trackedBrandId })).toEqual([
			'Example Ltd and Sample Group.',
			'Example Ltd, at https://example.com/.',
			'See https://example.com/ and https://sample.test/.'
		]);
		expect(await textsBehind({ metric: 'mention', trackedBrandId: own.trackedBrandId })).toEqual([
			'Example Ltd and Sample Group.',
			'Example Ltd, at https://example.com/.'
		]);
		expect(await textsBehind({ metric: 'citation', trackedBrandId: own.trackedBrandId })).toEqual([
			'Example Ltd, at https://example.com/.',
			'See https://example.com/ and https://sample.test/.'
		]);
		expect(
			await textsBehind({ metric: 'citation', trackedBrandId: sample.trackedBrandId })
		).toEqual(['Sample.', 'See https://example.com/ and https://sample.test/.']);
		expect(await textsBehind('basis')).toHaveLength(6);

		for (const brand of metrics.brands) {
			for (const metric of everyMetric) {
				const behind = await test.answers({
					period: january,
					figure: { metric, trackedBrandId: brand.trackedBrandId },
					page: 1
				});
				expect(behind.count, `${metric} of ${brand.name}`).toBe(brand[metric].answersWithHit);
				expect(behind.answers).toHaveLength(behind.count);
			}
		}
		const basis = await test.answers({ period: january, figure: 'basis', page: 1 });
		expect(basis.count).toBe(metrics.total.basis);
	});

	it('give, for each row of a breakdown, as many answers as its figure, and exactly those: a question’s, a provider’s, a group’s, and those in none of a grouping’s groups', async () => {
		await test.store(
			{
				day: '2027-01-10',
				text: 'Example Ltd in Leeds.',
				question: 'Who does the books in Leeds?'
			},
			{
				day: '2027-01-10',
				provider: 'chatgpt',
				text: 'Nobody in Leeds.',
				question: 'Who does the books in Leeds?'
			},
			{ day: '2027-01-11', text: 'Example Ltd on payroll.', question: 'Who runs payroll?' },
			{
				day: '2027-01-11',
				provider: 'chatgpt',
				text: 'See https://example.com/ on payroll.',
				question: 'Who runs payroll?'
			},
			{ day: '2027-01-12', text: 'Example Ltd is best.', question: 'Which firm is best?' },
			{ day: '2027-01-12', text: 'Nobody is best.', question: 'Which firm is best?' }
		);
		const metrics = await test.metrics({ period: january });
		const own = metrics.brands[0].trackedBrandId;
		const behind = (row: Row, figure: Figure = { metric: 'exposure', trackedBrandId: own }) =>
			test.answers({ period: january, figure, row, page: 1 });

		expect(textsOf(await behind({ provider: 'chatgpt' })).sort()).toEqual([
			'See https://example.com/ on payroll.'
		]);
		expect(textsOf(await behind({ grouping: 'Area', group: 'Payroll' })).sort()).toEqual([
			'Example Ltd on payroll.',
			'See https://example.com/ on payroll.'
		]);
		expect(textsOf(await behind({ grouping: 'Place', group: null }, 'basis')).sort()).toEqual([
			'Example Ltd is best.',
			'Example Ltd on payroll.',
			'Nobody is best.',
			'See https://example.com/ on payroll.'
		]);

		const figures = [
			...metrics.byQuestion.map((values) => ({ row: { question: values.questionId }, values })),
			...metrics.byProvider.map((values) => ({ row: { provider: values.provider }, values })),
			...metrics.byGroup.flatMap(({ grouping, groups }) =>
				groups.map((values) => ({ row: { grouping, group: values.group }, values }))
			)
		];
		expect(figures).toHaveLength(3 + 2 + 3 + 3);
		for (const { row, values } of figures) {
			for (const metric of everyMetric) {
				const answers = await behind(row, { metric, trackedBrandId: own });
				expect(answers.count, `${metric} in ${JSON.stringify(row)}`).toBe(
					values[metric].answersWithHit
				);
			}
			expect((await behind(row, 'basis')).count, `basis of ${JSON.stringify(row)}`).toBe(
				values.basis
			);
		}
	});

	it('give the answers to one question, a row of the breakdown by question', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd on payroll.', question: 'Who runs payroll?' },
			{ day: '2027-01-11', text: 'Nobody on payroll.', question: 'Who runs payroll?' },
			{ day: '2027-01-12', text: 'Example Ltd is best.', question: 'Which firm is best?' },
			{ day: '2026-12-12', text: 'Example Ltd on payroll, before.', question: 'Who runs payroll?' }
		);
		const [own] = (await test.metrics({ period: january })).brands;
		const [payroll] = await test.database.db
			.select({ id: questionTable.id })
			.from(questionTable)
			.where(eq(questionTable.text, 'Who runs payroll?'));
		const behind = (figure: Figure) =>
			test.answers({ period: january, figure, row: { question: payroll.id }, page: 1 });

		const mentioning = await behind({ metric: 'mention', trackedBrandId: own.trackedBrandId });
		const basis = await behind('basis');

		expect(mentioning.count).toBe(1);
		expect(textsOf(mentioning)).toEqual(['Example Ltd on payroll.']);
		expect(basis.count).toBe(2);
		expect(textsOf(basis)).toEqual(['Nobody on payroll.', 'Example Ltd on payroll.']);
	});

	it('refuse a row of a grouping or group the organisation does not have, listing those it has', async () => {
		const answers = (row: Row) => test.answers({ period: january, figure: 'basis', row, page: 1 });

		await expect(answers({ grouping: 'Area', group: 'Tax' })).rejects.toThrow(
			new UnknownGroupError('There is no group "Tax" in Area. Its groups are: Accounting, Payroll.')
		);
		await expect(answers({ grouping: 'Region', group: null })).rejects.toThrow(
			new UnknownGroupError('There is no grouping "Region". The groupings are: Area, Place.')
		);
	});

	it('narrow the answers to the providers and groups of the request, as the figures are', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd on payroll.', question: 'Who runs payroll?' },
			{
				day: '2027-01-10',
				provider: 'chatgpt',
				text: 'Example Ltd on payroll, says ChatGPT.',
				question: 'Who runs payroll?'
			},
			{ day: '2027-01-11', text: 'Example Ltd is best.', question: 'Which firm is best?' }
		);
		const request = { period: january, providers: ['chatgpt'], groups: ['Payroll'] };
		const [own] = (await test.metrics(request)).brands;

		const answers = await test.answers({
			...request,
			figure: { metric: 'mention', trackedBrandId: own.trackedBrandId },
			page: 1
		});

		expect(own.mention.answersWithHit).toBe(1);
		expect(answers.count).toBe(1);
		expect(textsOf(answers)).toEqual(['Example Ltd on payroll, says ChatGPT.']);
	});

	it('narrow the answers to the question of the request, as the figures are', async () => {
		await test.store(
			{ day: '2027-01-10', text: 'Example Ltd on payroll.', question: 'Who runs payroll?' },
			{ day: '2027-01-10', text: 'Nobody on payroll.', question: 'Who runs payroll?' },
			{ day: '2027-01-11', text: 'Example Ltd is best.', question: 'Which firm is best?' }
		);
		const request = { period: january, question: await test.questionId('Who runs payroll?') };
		const metrics = await test.metrics(request);
		const [own] = metrics.brands;

		const mentioning = await test.answers({
			...request,
			figure: { metric: 'mention', trackedBrandId: own.trackedBrandId },
			page: 1
		});
		const basis = await test.answers({ ...request, figure: 'basis', page: 1 });

		expect(own.mention.answersWithHit).toBe(1);
		expect(textsOf(mentioning)).toEqual(['Example Ltd on payroll.']);
		expect(basis.count).toBe(metrics.total.basis);
		expect(textsOf(basis).sort()).toEqual(['Example Ltd on payroll.', 'Nobody on payroll.']);
	});

	it('give the answers a page at a time, as many to a page as asked, newest first, so that the pages hold each answer once', async () => {
		// 30 answers, on six days, five a day, each a minute after the one before.
		const stored = Array.from({ length: 30 }, (_, i) => {
			const day = `2027-01-${String(10 + Math.floor(i / 5)).padStart(2, '0')}`;
			return { day, askedAt: `${day}T06:0${i % 5}:00Z`, text: `Example Ltd, answer ${i + 1}.` };
		});
		await test.store(...stored);
		const [own] = (await test.metrics({ period: january })).brands;
		const page = (page: number) =>
			test.answers({
				period: january,
				figure: { metric: 'mention', trackedBrandId: own.trackedBrandId },
				page,
				perPage: 25
			});

		const [first, second, third] = [await page(1), await page(2), await page(3)];

		expect([first.count, second.count, third.count]).toEqual([30, 30, 30]);
		expect(first.answers).toHaveLength(25);
		expect(second.answers).toHaveLength(5);
		expect(third.answers).toEqual([]);
		expect([...textsOf(first), ...textsOf(second)]).toEqual(stored.map((a) => a.text).reverse());
	});

	it('give each answer its day and time, provider, models, the settings it was asked with, how it ended and how its run started, its question’s id and text, its text and source references, and its hits', async () => {
		await test.store({
			day: '2027-01-10',
			askedAt: '2027-01-11T00:20:00Z',
			provider: 'chatgpt',
			model: 'gpt-6.1',
			modelThatAnswered: 'gpt-6.1-2027-01-01',
			webSearch: false,
			country: null,
			trigger: 'hand',
			finishReason: 'length',
			question: 'Which firm is best?',
			text: 'Example Ltd, Sample and Sample Group. See https://example.com/a and https://sample.test/b.',
			sourceReferences: [
				{ title: 'Example', url: 'https://example.com/guide' },
				{
					title: null,
					url: 'https://redirect.test/abc',
					redirect: { followed: true, finalUrl: 'https://www.sample.test/page' }
				},
				{ title: 'Gone', url: 'https://redirect.test/def', redirect: { followed: false } }
			]
		});
		const [own, sample] = (await test.metrics({ period: january })).brands;
		const best = await test.questionId('Which firm is best?');

		const {
			answers: [behind]
		} = await test.answers({ period: january, figure: 'basis', page: 1 });

		const ownBrand = { trackedBrandId: own.trackedBrandId, brand: 'Example Ltd', own: true };
		const competitor = { trackedBrandId: sample.trackedBrandId, brand: 'Sample Group', own: false };
		expect(behind).toEqual({
			id: expect.any(String) as string,
			callId: expect.any(String) as string,
			day: '2027-01-10',
			askedAt: new Date('2027-01-11T00:20:00Z'),
			provider: 'chatgpt',
			modelAskedFor: 'gpt-6.1',
			modelThatAnswered: 'gpt-6.1-2027-01-01',
			settings: { effort: 'medium', webSearch: false, country: null, longestAnswer: 16000 },
			finishReason: 'length',
			trigger: 'hand',
			questionId: best,
			question: 'Which firm is best?',
			// Asked in its question's text now.
			askedAs: null,
			text: 'Example Ltd, Sample and Sample Group. See https://example.com/a and https://sample.test/b.',
			sourceReferences: [
				{ title: 'Example', url: 'https://example.com/guide' },
				{
					title: null,
					url: 'https://redirect.test/abc',
					redirect: { followed: true, finalUrl: 'https://www.sample.test/page' }
				},
				{ title: 'Gone', url: 'https://redirect.test/def', redirect: { followed: false } }
			],
			hits: [
				{ kind: 'mention', ...ownBrand, nameVariant: 'Example Ltd' },
				{
					kind: 'citation',
					...ownBrand,
					domainId: anId,
					domain: 'example.com',
					address: 'https://example.com/a'
				},
				{
					kind: 'citation',
					...ownBrand,
					domainId: anId,
					domain: 'example.com',
					address: 'https://example.com/guide'
				},
				{ kind: 'mention', ...competitor, nameVariant: 'Sample' },
				{ kind: 'mention', ...competitor, nameVariant: 'Sample Group' },
				{
					kind: 'citation',
					...competitor,
					domainId: anId,
					domain: 'sample.test',
					address: 'https://sample.test/b'
				},
				{
					kind: 'citation',
					...competitor,
					domainId: anId,
					domain: 'sample.test',
					address: 'https://www.sample.test/page'
				}
			],
			// The positions for marking, which the tests below look into.
			positions: expect.any(Object) as unknown
		});
	});
});

describe('the positions for marking an answer behind a figure', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	/** The answer stored on 10 January, the only one in the basis. */
	async function onlyAnswer() {
		const {
			answers: [behind]
		} = await test.answers({ period: january, figure: 'basis', page: 1 });
		return behind;
	}

	/** What the text holds at a position. */
	const at = (text: string, { start, end }: { start: number; end: number }) =>
		text.slice(start, end);

	it('give where each mention, web address and email address is, with the brand, name variant and domain of each hit, matching the hits stored', async () => {
		const text =
			'Sample Group and Example Ltd. Ask Example Ltd at info@example.com, ' +
			'or see https://example.com/a, [Sample](https://sample.test/b) and www.other.test.';
		await test.store({
			day: '2027-01-10',
			text,
			sourceReferences: [{ title: 'Guide', url: 'https://example.com/guide' }]
		});
		const [own, sample] = (await test.metrics({ period: january })).brands;
		const ownBrand = { trackedBrandId: own.trackedBrandId, brand: 'Example Ltd', own: true };
		const competitor = { trackedBrandId: sample.trackedBrandId, brand: 'Sample Group', own: false };

		const behind = await onlyAnswer();

		const { mentions, webAddresses, emailAddresses } = behind.positions;
		expect(
			mentions.map(({ positions, ...m }) => ({ ...m, found: positions.map((p) => at(text, p)) }))
		).toEqual([
			{
				kind: 'mention',
				...ownBrand,
				nameVariant: 'Example Ltd',
				found: ['Example Ltd', 'Example Ltd']
			},
			{ kind: 'mention', ...competitor, nameVariant: 'Sample', found: ['Sample', 'Sample'] },
			{ kind: 'mention', ...competitor, nameVariant: 'Sample Group', found: ['Sample Group'] }
		]);
		expect(
			webAddresses.map(({ position, citations }) => ({ found: at(text, position), citations }))
		).toEqual([
			{
				found: 'https://example.com/a',
				citations: [
					{
						kind: 'citation',
						...ownBrand,
						domainId: anId,
						domain: 'example.com',
						address: 'https://example.com/a'
					}
				]
			},
			{
				found: 'https://sample.test/b',
				citations: [
					{
						kind: 'citation',
						...competitor,
						domainId: anId,
						domain: 'sample.test',
						address: 'https://sample.test/b'
					}
				]
			},
			{ found: 'www.other.test', citations: [] }
		]);
		expect(emailAddresses.map((p) => at(text, p))).toEqual(['info@example.com']);

		// Every mention stored has its positions, and every citation of an address in the text.
		const key = (h: HitBehind) =>
			h.kind === 'mention' ? `${h.brand}: ${h.nameVariant}` : `${h.brand}: ${h.address}`;
		expect(mentions.map(key)).toEqual(behind.hits.filter((h) => h.kind === 'mention').map(key));
		expect(webAddresses.flatMap((w) => w.citations).map(key)).toEqual(
			behind.hits
				.filter((h) => h.kind === 'citation' && h.address !== 'https://example.com/guide')
				.map(key)
		);
	});

	it('give, for an address that points to the domains of two brands, a citation of each', async () => {
		// Sample Group also has the pages under example.com/sample.
		await test.importSettings(
			settings.replace(
				domain('sample.test'),
				domain('sample.test') + domain('example.com', String.raw`^https?://example\.com/sample/`)
			)
		);
		const text = 'See https://example.com/sample/page.';
		await test.store({ day: '2027-01-10', text });

		const { webAddresses } = (await onlyAnswer()).positions;

		expect(webAddresses).toHaveLength(1);
		expect(at(text, webAddresses[0].position)).toBe('https://example.com/sample/page');
		expect(webAddresses[0].citations.map((c) => [c.brand, c.domain])).toEqual([
			['Example Ltd', 'example.com'],
			['Sample Group', 'example.com']
		]);
	});

	it('follow the settings that the stored hits were worked out by, after an import changes them', async () => {
		const text = 'Example Limited and Example Ltd.';
		await test.store({ day: '2027-01-10', text });
		await test.importSettings(
			settings.replace(
				brand('Example Ltd', ['Example Ltd'], { own: true }),
				brand('Example Ltd', ['Example Ltd', 'Example Limited'], { own: true })
			)
		);

		const behind = await onlyAnswer();

		expect(behind.hits.map((h) => (h.kind === 'mention' ? h.nameVariant : h.address))).toEqual([
			'Example Limited',
			'Example Ltd'
		]);
		expect(
			behind.positions.mentions.map((m) => [m.nameVariant, ...m.positions.map((p) => at(text, p))])
		).toEqual([
			['Example Limited', 'Example Limited'],
			['Example Ltd', 'Example Ltd']
		]);
	});

	it('give none for an answer with no hit, web address or email address', async () => {
		await test.store({ day: '2027-01-10', text: 'Nobody.' });

		expect((await onlyAnswer()).positions).toEqual({
			mentions: [],
			webAddresses: [],
			emailAddresses: []
		});
	});
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startMetricsTest, type MetricsTest } from '#test/metrics.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import {
	answersInAPage,
	type AnswerWithHits,
	type AnswersCounted,
	type CountsRequest
} from './metrics.ts';

// The answers counted, from the fourth function of the metrics module: every
// answer counted in the period under the filters, oldest first, with its
// hits, in pages, as many as the basis.

/** The settings but the organisation and its schedule. */
const parts = [
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	brand('Sample Group', ['Sample Group', 'Sample']),
	domain('sample.test'),
	groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
	question('Who does the books in Leeds?', 'groups = ["Accounting", "Leeds"]'),
	question('Who runs payroll?', 'groups = ["Payroll"]'),
	question('Which firm is best?')
];

const settings = settingsFile({}, ...parts);

/** The 28 days to 31 January 2027. */
const january = { first: '2027-01-04', last: '2027-01-31' };

/** Every answer counted, page after page. */
async function answersOf(counted: AnswersCounted): Promise<AnswerWithHits[]> {
	const answers: AnswerWithHits[] = [];
	for await (const page of counted.pages) answers.push(...page);
	return answers;
}

/** The texts of the answers, in the order given. */
const textsOf = (answers: AnswerWithHits[]) => answers.map((a) => a.text);

describe('the answers counted', () => {
	let test: MetricsTest;

	beforeEach(async () => (test = await startMetricsTest(settings)));
	afterEach(() => test.drop());

	it('give every answer counted in the period, oldest first by day and time, as many as the basis', async () => {
		await test.store(
			{ day: '2027-01-12', askedAt: '2027-01-12T23:30:00Z', text: 'Example Ltd, at night.' },
			{ day: '2027-01-10', askedAt: '2027-01-10T06:20:00Z', text: 'Nobody, later.' },
			{ day: '2027-01-10', askedAt: '2027-01-10T06:05:00Z', text: 'Example Ltd, early.' },
			{ day: '2027-01-20', provider: 'chatgpt', text: 'Sample, from ChatGPT.' },
			{ day: '2027-01-15', text: 'Nobody, by hand.', trigger: 'hand' },
			{ day: '2027-01-03', text: 'Example Ltd, before the period.' },
			{ day: '2027-02-01', text: 'Example Ltd, after the period.' }
		);

		const answers = await answersOf(await test.answersCounted({ period: january }));

		expect(textsOf(answers)).toEqual([
			'Example Ltd, early.',
			'Nobody, later.',
			'Example Ltd, at night.',
			'Nobody, by hand.',
			'Sample, from ChatGPT.'
		]);
		expect(answers).toHaveLength((await test.metrics({ period: january })).total.basis);
	});

	it('leave out the answers before the measurement start, those awaiting analysis or analysed by older rules, and the failed calls', async () => {
		await test.importSettings(settingsFile({ measurementStart: '2027-01-06' }, ...parts));
		await test.store(
			{ day: '2027-01-05', text: 'Example Ltd, before the measurement start.' },
			{ day: '2027-01-06', text: 'Example Ltd, on the measurement start.' },
			{ day: '2027-01-06', text: 'Example Ltd, awaiting analysis.', analysis: 'none' },
			{ day: '2027-01-07', text: 'Example Ltd, analysed by older rules.', analysis: 'outdated' },
			{ day: '2027-01-08', text: 'Nobody, after it.' }
		);
		await test.storeFailedCalls({ day: '2027-01-08' }, { day: '2027-01-09', trigger: 'hand' });

		const answers = await answersOf(await test.answersCounted({ period: january }));

		expect(textsOf(answers)).toEqual([
			'Example Ltd, on the measurement start.',
			'Nobody, after it.'
		]);
		expect(answers).toHaveLength((await test.metrics({ period: january })).total.basis);
	});

	it('give the answers that pass the filters, as many as the basis under them: the providers, the groups and the question', async () => {
		await test.store(
			{
				day: '2027-01-10',
				askedAt: '2027-01-10T06:00:00Z',
				text: 'Claude in Leeds.',
				question: 'Who does the books in Leeds?'
			},
			{
				day: '2027-01-10',
				askedAt: '2027-01-10T06:01:00Z',
				provider: 'chatgpt',
				text: 'ChatGPT in Leeds.',
				question: 'Who does the books in Leeds?'
			},
			{
				day: '2027-01-11',
				askedAt: '2027-01-11T06:00:00Z',
				text: 'Claude on payroll.',
				question: 'Who runs payroll?'
			},
			{
				day: '2027-01-11',
				askedAt: '2027-01-11T06:01:00Z',
				provider: 'chatgpt',
				text: 'ChatGPT on payroll.',
				question: 'Who runs payroll?'
			},
			{ day: '2027-01-12', text: 'Claude on the best.', question: 'Which firm is best?' }
		);
		const payroll = await test.questionId('Who runs payroll?');
		const filters: [Omit<CountsRequest, 'organisationId' | 'period'>, string[]][] = [
			[{ providers: ['chatgpt'] }, ['ChatGPT in Leeds.', 'ChatGPT on payroll.']],
			[
				{ groups: ['Accounting', 'Payroll'] },
				['Claude in Leeds.', 'ChatGPT in Leeds.', 'Claude on payroll.', 'ChatGPT on payroll.']
			],
			[{ groups: ['Payroll', 'York'] }, []],
			[{ providers: ['claude'], question: payroll }, ['Claude on payroll.']]
		];

		for (const [filter, texts] of filters) {
			const request = { period: january, ...filter };
			const answers = await answersOf(await test.answersCounted(request));

			expect(textsOf(answers), JSON.stringify(filter)).toEqual(texts);
			expect(answers).toHaveLength((await test.metrics(request)).total.basis);
		}
	});

	it('give each answer as the answers behind a figure give it, without the positions: its question’s id and text, the text it was asked as, and its hits, among the rest', async () => {
		await test.store(
			{
				day: '2027-01-10',
				askedAt: '2027-01-10T06:00:00Z',
				provider: 'chatgpt',
				model: 'gpt-6.1',
				modelThatAnswered: 'gpt-6.1-2027-01-01',
				webSearch: false,
				country: null,
				trigger: 'hand',
				finishReason: 'length',
				question: 'Who runs payroll?',
				askedAs: 'Who runs the payrol?',
				text: 'Example Ltd and Sample. See https://sample.test/b.',
				sourceReferences: [
					{
						title: null,
						url: 'https://redirect.test/abc',
						redirect: { followed: true, finalUrl: 'https://www.example.com/page' }
					}
				]
			},
			{ day: '2027-01-11', question: 'Which firm is best?', text: 'Nobody.' }
		);
		const payroll = await test.questionId('Who runs payroll?');
		const best = await test.questionId('Which firm is best?');

		const counted = await answersOf(await test.answersCounted({ period: january }));

		const behind = await test.answers({ period: january, figure: 'basis', page: 1 });
		expect(behind.answers.toReversed()).toEqual(
			counted.map((answer) => ({ ...answer, positions: expect.any(Object) as unknown }))
		);
		const [corrected, asked] = counted;
		expect(corrected).toMatchObject({
			day: '2027-01-10',
			askedAt: new Date('2027-01-10T06:00:00Z'),
			provider: 'chatgpt',
			modelAskedFor: 'gpt-6.1',
			modelThatAnswered: 'gpt-6.1-2027-01-01',
			settings: { effort: 'medium', webSearch: false, country: null, longestAnswer: 16000 },
			finishReason: 'length',
			trigger: 'hand',
			questionId: payroll,
			question: 'Who runs payroll?',
			askedAs: 'Who runs the payrol?'
		});
		expect(
			corrected.hits.map((h) =>
				h.kind === 'mention'
					? [h.brand, h.own, 'mention', h.nameVariant]
					: [h.brand, h.own, 'citation', h.domain, h.address]
			)
		).toEqual([
			['Example Ltd', true, 'mention', 'Example Ltd'],
			['Example Ltd', true, 'citation', 'example.com', 'https://www.example.com/page'],
			['Sample Group', false, 'mention', 'Sample'],
			['Sample Group', false, 'citation', 'sample.test', 'https://sample.test/b']
		]);
		expect(asked).toMatchObject({ questionId: best, askedAs: null, hits: [] });
	});

	it('give the answers of a period that holds more than a page holds, page after page, each once, oldest first', async () => {
		// Two answers a day for a fortnight, and a page and a half more on the 20th, all at the same moment.
		const stored = [
			...Array.from({ length: 28 }, (_, i) => {
				const day = `2027-01-${String(4 + Math.floor(i / 2)).padStart(2, '0')}`;
				return {
					day,
					askedAt: `${day}T06:0${i % 2}:00Z`,
					text: `On ${day}, answer ${(i % 2) + 1}.`
				};
			}),
			...Array.from({ length: answersInAPage * 1.5 }, (_, i) => ({
				day: '2027-01-20',
				askedAt: '2027-01-20T06:00:00Z',
				text: `On 2027-01-20, at once, answer ${i + 1}.`
			}))
		];
		await test.store(...stored.toReversed());

		const counted = await test.answersCounted({ period: january });
		const pages: AnswerWithHits[][] = [];
		for await (const page of counted.pages) pages.push(page);

		expect(pages.map((p) => p.length)).toEqual([answersInAPage, stored.length - answersInAPage]);
		const answers = pages.flat();
		expect(new Set(answers.map((a) => a.id)).size).toBe(stored.length);
		expect(textsOf(answers).toSorted()).toEqual(stored.map((a) => a.text).toSorted());
		expect(answers.map((a) => [a.day, a.askedAt.toISOString()])).toEqual(
			stored.map((a) => [a.day, new Date(a.askedAt).toISOString()])
		);
		const atOnce = answers.filter((a) => a.day === '2027-01-20').map((a) => a.id);
		expect(atOnce).toEqual(atOnce.toSorted());
	});
});

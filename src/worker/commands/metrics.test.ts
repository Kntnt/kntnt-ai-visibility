import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer } from '#test/fake-provider.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import { CommandError } from '../command.ts';
import { metrics } from './metrics.ts';
import { run } from './run.ts';

const settings = settingsFile(
	{},
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	brand('Sample Group', ['Sample Group', 'Sample']),
	domain('sample.test'),
	question('Which firm is best?'),
	question('Who runs payroll for a café?')
);

/** The error for options that are not written as the command takes them. */
const usage =
	'Write the command as metrics [--day YYYY-MM-DD] [--window <days>] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--organisation <slug>]';

describe('metrics', () => {
	let collection: Collection;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
		await collection.importSettings(settings);
	});
	afterEach(() => collection.stop());

	/** Lets the providers answer the questions in a run by hand, and the worker analyse the answers. */
	async function answers() {
		const { claude, chatgpt } = collection.providers;
		claude.gives(
			'Which firm is best?',
			answer({
				text: 'Example Ltd and Sample Group.',
				sourceReferences: [{ title: 'Example Ltd', url: 'https://example.com/' }]
			})
		);
		claude.gives('Who runs payroll for a café?', answer({ text: 'Sample Group.' }));
		chatgpt.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		chatgpt.gives(
			'Who runs payroll for a café?',
			answer({ text: 'Sample, at https://sample.test/.' })
		);
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;
	}

	it('prints the own brand’s exposure rate, mention rate and citation rate, in all and by provider, and the three rates of all the tracked brands, each from highest to lowest', async () => {
		await answers();
		await collection.clock.setTime('2027-01-06T09:30:00Z');

		await collection.command(metrics);

		expect(collection.output).toEqual([
			'Organisation: Example Ltd (example)',
			'Day: 2027-01-05',
			'Period: 2026-12-09 to 2027-01-05',
			'Comparison: none, by default, since there are no answers a year earlier or in the previous period',
			'Basis: 4 answers',
			'Providers: all',
			'Groups: all',
			'Exposure rate of Example Ltd: 50.0% (15.0–85.0%) of 4 answers',
			'Mention rate of Example Ltd: 50.0% (15.0–85.0%) of 4 answers',
			'Citation rate of Example Ltd: 25.0% (4.6–69.9%) of 4 answers',
			'Exposure rate of Example Ltd by provider:',
			'  chatgpt: 50.0% (9.5–90.5%) of 2 answers',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Mention rate of Example Ltd by provider:',
			'  chatgpt: 50.0% (9.5–90.5%) of 2 answers',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Citation rate of Example Ltd by provider:',
			'  chatgpt: 0.0% (0.0–65.8%) of 2 answers',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Exposure rates of the tracked brands, from highest to lowest:',
			'  Sample Group: 75.0% (30.1–95.4%) of 4 answers',
			'  Example Ltd: 50.0% (15.0–85.0%) of 4 answers',
			'Mention rates of the tracked brands, from highest to lowest:',
			'  Sample Group: 75.0% (30.1–95.4%) of 4 answers',
			'  Example Ltd: 50.0% (15.0–85.0%) of 4 answers',
			'Citation rates of the tracked brands, from highest to lowest:',
			'  Example Ltd: 25.0% (4.6–69.9%) of 4 answers',
			'  Sample Group: 25.0% (4.6–69.9%) of 4 answers',
			'Change records in the period, 2026-12-09 to 2027-01-05:',
			'  2027-01-05 domain: Domain added to Example Ltd: example.com, ' +
				'with the pattern ^https?://([a-z0-9-]+\\.)*example\\.com(:[0-9]+)?([/?#]|$)',
			'  2027-01-05 domain: Domain added to Sample Group: sample.test, ' +
				'with the pattern ^https?://([a-z0-9-]+\\.)*sample\\.test(:[0-9]+)?([/?#]|$)',
			'  2027-01-05 endings: Endings set: "s".',
			'  2027-01-05 provider: Provider added: chatgpt, switched on, model chatgpt-model, ' +
				'effort medium, web search on, country GB, longest answer 16,000 tokens.',
			'  2027-01-05 provider: Provider added: claude, switched on, model claude-model, ' +
				'effort medium, web search on, country GB, longest answer 16,000 tokens.',
			'  2027-01-05 question: Question added: "Which firm is best?"',
			'  2027-01-05 question: Question added: "Who runs payroll for a café?"',
			'  2027-01-05 schedule: Schedule set: 7 times a week, at 06:00 in the time zone Europe/London.',
			'  2027-01-05 tracked-brand: Tracked brand added: Example Ltd, the own brand, ' +
				'with the name variants "Example Ltd".',
			'  2027-01-05 tracked-brand: Tracked brand added: Sample Group, ' +
				'with the name variants "Sample" and "Sample Group".'
		]);
	});

	it('prints the value a year earlier and the year-on-year change beside each value, and the change records of each window, comparing by default with a year earlier if it has answers', async () => {
		await answers();
		await collection.clock.setTime('2028-01-05T09:30:00Z');
		await collection.importSettings(settings + question('Is it asked?', 'paused = true'));
		const { claude, chatgpt } = collection.providers;
		claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		claude.gives('Who runs payroll for a café?', answer({ text: 'Example Ltd.' }));
		chatgpt.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		chatgpt.gives('Who runs payroll for a café?', answer({ text: 'Nobody.' }));
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(metrics, '--day', '2028-01-05');

		expect(collection.output.slice(2)).toEqual([
			'Period: 2027-12-09 to 2028-01-05',
			'Comparison: a year earlier, 2026-12-09 to 2027-01-05, by default',
			'Basis: 4 answers',
			'Providers: all',
			'Groups: all',
			'Exposure rate of Example Ltd: 75.0% (30.1–95.4%) of 4 answers; ' +
				'a year earlier 50.0% of 4 answers; change +25.0 points (-32.0 to +65.5)',
			'Mention rate of Example Ltd: 75.0% (30.1–95.4%) of 4 answers; ' +
				'a year earlier 50.0% of 4 answers; change +25.0 points (-32.0 to +65.5)',
			'Citation rate of Example Ltd: 0.0% (0.0–49.0%) of 4 answers; ' +
				'a year earlier 25.0% of 4 answers; change -25.0 points (-69.9 to +28.1)',
			'Exposure rate of Example Ltd by provider:',
			'  chatgpt: 50.0% (9.5–90.5%) of 2 answers; ' +
				'a year earlier 50.0% of 2 answers; change 0.0 points (-57.3 to +57.3)',
			'  claude: 100.0% (34.2–100.0%) of 2 answers; ' +
				'a year earlier 50.0% of 2 answers; change +50.0 points (-27.3 to +90.5)',
			'Mention rate of Example Ltd by provider:',
			'  chatgpt: 50.0% (9.5–90.5%) of 2 answers; ' +
				'a year earlier 50.0% of 2 answers; change 0.0 points (-57.3 to +57.3)',
			'  claude: 100.0% (34.2–100.0%) of 2 answers; ' +
				'a year earlier 50.0% of 2 answers; change +50.0 points (-27.3 to +90.5)',
			'Citation rate of Example Ltd by provider:',
			'  chatgpt: 0.0% (0.0–65.8%) of 2 answers; ' +
				'a year earlier 0.0% of 2 answers; change 0.0 points (-65.8 to +65.8)',
			'  claude: 0.0% (0.0–65.8%) of 2 answers; ' +
				'a year earlier 50.0% of 2 answers; change -50.0 points (-90.5 to +27.3)',
			'Exposure rates of the tracked brands, from highest to lowest:',
			'  Example Ltd: 75.0% (30.1–95.4%) of 4 answers; ' +
				'a year earlier 50.0% of 4 answers; change +25.0 points (-32.0 to +65.5)',
			'  Sample Group: 0.0% (0.0–49.0%) of 4 answers; ' +
				'a year earlier 75.0% of 4 answers; change -75.0 points (-95.4 to -8.5)',
			'Mention rates of the tracked brands, from highest to lowest:',
			'  Example Ltd: 75.0% (30.1–95.4%) of 4 answers; ' +
				'a year earlier 50.0% of 4 answers; change +25.0 points (-32.0 to +65.5)',
			'  Sample Group: 0.0% (0.0–49.0%) of 4 answers; ' +
				'a year earlier 75.0% of 4 answers; change -75.0 points (-95.4 to -8.5)',
			'Citation rates of the tracked brands, from highest to lowest:',
			'  Example Ltd: 0.0% (0.0–49.0%) of 4 answers; ' +
				'a year earlier 25.0% of 4 answers; change -25.0 points (-69.9 to +28.1)',
			'  Sample Group: 0.0% (0.0–49.0%) of 4 answers; ' +
				'a year earlier 25.0% of 4 answers; change -25.0 points (-69.9 to +28.1)',
			'Change records in the comparison, 2026-12-09 to 2027-01-05:',
			'  2027-01-05 domain: Domain added to Example Ltd: example.com, ' +
				'with the pattern ^https?://([a-z0-9-]+\\.)*example\\.com(:[0-9]+)?([/?#]|$)',
			'  2027-01-05 domain: Domain added to Sample Group: sample.test, ' +
				'with the pattern ^https?://([a-z0-9-]+\\.)*sample\\.test(:[0-9]+)?([/?#]|$)',
			'  2027-01-05 endings: Endings set: "s".',
			'  2027-01-05 provider: Provider added: chatgpt, switched on, model chatgpt-model, ' +
				'effort medium, web search on, country GB, longest answer 16,000 tokens.',
			'  2027-01-05 provider: Provider added: claude, switched on, model claude-model, ' +
				'effort medium, web search on, country GB, longest answer 16,000 tokens.',
			'  2027-01-05 question: Question added: "Which firm is best?"',
			'  2027-01-05 question: Question added: "Who runs payroll for a café?"',
			'  2027-01-05 schedule: Schedule set: 7 times a week, at 06:00 in the time zone Europe/London.',
			'  2027-01-05 tracked-brand: Tracked brand added: Example Ltd, the own brand, ' +
				'with the name variants "Example Ltd".',
			'  2027-01-05 tracked-brand: Tracked brand added: Sample Group, ' +
				'with the name variants "Sample" and "Sample Group".',
			'Change records in the period, 2027-12-09 to 2028-01-05:',
			'  2028-01-05 question: Question added, paused: "Is it asked?"'
		]);
	});

	it('takes the comparison, and says which one it compares with by default, and why', async () => {
		await answers();
		await collection.clock.setTime('2027-02-01T09:30:00Z');
		const { claude, chatgpt } = collection.providers;
		claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		claude.gives('Who runs payroll for a café?', answer({ text: 'Example Ltd.' }));
		chatgpt.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		chatgpt.gives('Who runs payroll for a café?', answer({ text: 'Nobody.' }));
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;
		/** The period, the comparison and the own brand's exposure rate that the command prints. */
		const heading = async (...args: string[]) => {
			await collection.command(metrics, '--day', '2027-02-02', ...args);
			const [, , period, comparison, , , , exposure] = collection.output.splice(0);
			return [period, comparison, exposure];
		};

		expect(await heading()).toEqual([
			'Period: 2027-01-06 to 2027-02-02',
			'Comparison: the previous period, 2026-12-09 to 2027-01-05, by default, ' +
				'since there are no answers a year earlier',
			'Exposure rate of Example Ltd: 75.0% (30.1–95.4%) of 4 answers; ' +
				'in the previous period 50.0% of 4 answers; change +25.0 points (-32.0 to +65.5)'
		]);
		expect(await heading('--compare', 'previous')).toEqual([
			'Period: 2027-01-06 to 2027-02-02',
			'Comparison: the previous period, 2026-12-09 to 2027-01-05',
			'Exposure rate of Example Ltd: 75.0% (30.1–95.4%) of 4 answers; ' +
				'in the previous period 50.0% of 4 answers; change +25.0 points (-32.0 to +65.5)'
		]);
		expect(await heading('--compare=year')).toEqual([
			'Period: 2027-01-06 to 2027-02-02',
			'Comparison: a year earlier, 2026-01-06 to 2026-02-02',
			'Exposure rate of Example Ltd: 75.0% (30.1–95.4%) of 4 answers; ' +
				'a year earlier – of 0 answers; change –'
		]);
		expect(await heading('--compare', 'none')).toEqual([
			'Period: 2027-01-06 to 2027-02-02',
			'Comparison: none',
			'Exposure rate of Example Ltd: 75.0% (30.1–95.4%) of 4 answers'
		]);
	});

	it('takes yesterday in the organisation’s time zone, and a window of 28 days, unless told otherwise', async () => {
		await collection.importSettings(settings.replace('Europe/London', 'Asia/Tokyo'));
		// 00:30 on 6 January in Tokyo, and still 5 January in London.
		await collection.clock.setTime('2027-01-05T15:30:00Z');

		await collection.command(metrics);

		expect(collection.output.slice(1, 3)).toEqual([
			'Day: 2027-01-05',
			'Period: 2026-12-09 to 2027-01-05'
		]);
	});

	it('takes the day, the window’s length and the providers', async () => {
		await answers();

		await collection.command(
			metrics,
			'--day',
			'2027-01-05',
			'--window',
			'7',
			'--provider',
			'claude'
		);

		expect(collection.output.slice(0, 17)).toEqual([
			'Organisation: Example Ltd (example)',
			'Day: 2027-01-05',
			'Period: 2026-12-30 to 2027-01-05',
			'Comparison: none, by default, since there are no answers a year earlier or in the previous period',
			'Basis: 2 answers',
			'Providers: claude',
			'Groups: all',
			'Exposure rate of Example Ltd: 50.0% (9.5–90.5%) of 2 answers',
			'Mention rate of Example Ltd: 50.0% (9.5–90.5%) of 2 answers',
			'Citation rate of Example Ltd: 50.0% (9.5–90.5%) of 2 answers',
			'Exposure rate of Example Ltd by provider:',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Mention rate of Example Ltd by provider:',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Citation rate of Example Ltd by provider:',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Exposure rates of the tracked brands, from highest to lowest:'
		]);

		collection.output.length = 0;
		await collection.command(
			metrics,
			'--provider=gemini',
			'--day=2027-01-05',
			'--provider',
			'claude'
		);

		expect(collection.output.slice(4, 6)).toEqual([
			'Basis: 2 answers',
			'Providers: claude and gemini'
		]);
	});

	it('prints the own brand’s exposure rate, mention rate and citation rate by group, grouping by grouping, with a row for the answers in no group, and takes the groups', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				domain('example.com'),
				provider('claude'),
				provider('chatgpt'),
				brand('Sample Group', ['Sample Group', 'Sample']),
				groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
				question('Which firm is best?', 'groups = ["Accounting", "Leeds"]'),
				question('Who runs payroll for a café?', 'groups = ["Payroll"]')
			)
		);
		await answers();

		await collection.command(metrics, '--day', '2027-01-05');

		expect(collection.output.slice(19, 43)).toEqual([
			'Exposure rate of Example Ltd by Area:',
			'  Accounting: 100.0% (34.2–100.0%) of 2 answers',
			'  Payroll: 0.0% (0.0–65.8%) of 2 answers',
			'  no group: – (–) of 0 answers',
			'Mention rate of Example Ltd by Area:',
			'  Accounting: 100.0% (34.2–100.0%) of 2 answers',
			'  Payroll: 0.0% (0.0–65.8%) of 2 answers',
			'  no group: – (–) of 0 answers',
			'Citation rate of Example Ltd by Area:',
			'  Accounting: 50.0% (9.5–90.5%) of 2 answers',
			'  Payroll: 0.0% (0.0–65.8%) of 2 answers',
			'  no group: – (–) of 0 answers',
			'Exposure rate of Example Ltd by Place:',
			'  Leeds: 100.0% (34.2–100.0%) of 2 answers',
			'  York: – (–) of 0 answers',
			'  no group: 0.0% (0.0–65.8%) of 2 answers',
			'Mention rate of Example Ltd by Place:',
			'  Leeds: 100.0% (34.2–100.0%) of 2 answers',
			'  York: – (–) of 0 answers',
			'  no group: 0.0% (0.0–65.8%) of 2 answers',
			'Citation rate of Example Ltd by Place:',
			'  Leeds: 50.0% (9.5–90.5%) of 2 answers',
			'  York: – (–) of 0 answers',
			'  no group: 0.0% (0.0–65.8%) of 2 answers'
		]);

		collection.output.length = 0;
		await collection.command(
			metrics,
			'--day=2027-01-05',
			'--group',
			'Payroll',
			'--group',
			'Accounting',
			'--group=Leeds'
		);

		expect(collection.output.slice(4, 9)).toEqual([
			'Basis: 2 answers',
			'Providers: all',
			'Groups: Accounting, Leeds and Payroll',
			'Exposure rate of Example Ltd: 100.0% (34.2–100.0%) of 2 answers',
			'Mention rate of Example Ltd: 100.0% (34.2–100.0%) of 2 answers'
		]);
		await expect(collection.command(metrics, '--group', 'Hull')).rejects.toThrow(
			new CommandError(
				'There is no group "Hull". The groups are: Accounting, Leeds, Payroll, York.'
			)
		);
	});

	it('prints a dash for each value of an empty period', async () => {
		await collection.command(metrics);

		expect(collection.output.slice(3)).toEqual([
			'Comparison: none, by default, since there are no answers a year earlier or in the previous period',
			'Basis: 0 answers',
			'Providers: all',
			'Groups: all',
			'Exposure rate of Example Ltd: – (–) of 0 answers',
			'Mention rate of Example Ltd: – (–) of 0 answers',
			'Citation rate of Example Ltd: – (–) of 0 answers',
			'Exposure rate of Example Ltd by provider: –',
			'Mention rate of Example Ltd by provider: –',
			'Citation rate of Example Ltd by provider: –',
			'Exposure rates of the tracked brands, from highest to lowest:',
			'  Example Ltd: – (–) of 0 answers',
			'  Sample Group: – (–) of 0 answers',
			'Mention rates of the tracked brands, from highest to lowest:',
			'  Example Ltd: – (–) of 0 answers',
			'  Sample Group: – (–) of 0 answers',
			'Citation rates of the tracked brands, from highest to lowest:',
			'  Example Ltd: – (–) of 0 answers',
			'  Sample Group: – (–) of 0 answers',
			'Change records in the period, 2026-12-08 to 2027-01-04: none'
		]);
	});

	it('says how many answers in the period await analysis', async () => {
		await collection.breakAnalysis();
		collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(metrics, '--day', '2027-01-05');

		expect(collection.output).toContain('Basis: 0 answers');
		expect(collection.output.at(-1)).toBe(
			'4 answers in the period await analysis, and count in no value yet.'
		);
	});

	it('says when the period begins before the measurement start', async () => {
		await collection.importSettings(
			settings.replace(/^time_zone = .*$/m, (line) => `${line}\nmeasurement_start = "2027-01-01"`)
		);

		await collection.command(metrics, '--day', '2027-01-05');
		const before = collection.output.splice(0);
		await collection.command(metrics, '--day', '2027-01-28');
		const after = collection.output.splice(0);

		expect(before.at(-1)).toBe(
			'The period begins before the measurement start, 2027-01-01, and its answers from before then count in no value.'
		);
		expect(after.filter((line) => line.includes('measurement start'))).toEqual([]);
	});

	it.each([
		[
			['--organisation', 'nobody'],
			'There is no organisation with the slug "nobody". This installation holds Example Ltd (example).'
		],
		[
			['--provider', 'claud'],
			'There is no provider "claud". The providers are: claude, chatgpt, gemini.'
		],
		[['--group', 'Leeds'], 'There is no group "Leeds". The organisation has no groups.'],
		[
			['--day', '2027-02-30'],
			'The day must be a date as YYYY-MM-DD, such as 2027-01-31, not "2027-02-30".'
		],
		[
			['--day', '5 January'],
			'The day must be a date as YYYY-MM-DD, such as 2027-01-31, not "5 January".'
		],
		[
			['--window', '0'],
			'The window must be a whole number of days, at least 1, such as 28, not "0".'
		],
		[
			['--window=-7'],
			'The window must be a whole number of days, at least 1, such as 28, not "-7".'
		],
		[
			['--window', '1.5'],
			'The window must be a whole number of days, at least 1, such as 28, not "1.5".'
		],
		[['--compare', 'month'], 'The comparison must be year, previous or none, not "month".'],
		[['--colour', 'red'], usage],
		[['--day'], usage],
		[['example'], usage]
	])('refuses %j with a clear error', async (args, message) => {
		await expect(collection.command(metrics, ...args)).rejects.toThrow(new CommandError(message));
	});
});

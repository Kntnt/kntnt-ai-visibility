import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer } from '#test/fake-provider.ts';
import {
	company,
	domain,
	groupings,
	provider,
	question,
	settingsFile
} from '#test/settings-file.ts';
import { CommandError } from '../command.ts';
import { metrics } from './metrics.ts';
import { run } from './run.ts';

const settings = settingsFile(
	{},
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	company('Sample Group', ['Sample Group', 'Sample']),
	question('Which firm is best?'),
	question('Who runs payroll for a café?')
);

/** The error for options that are not written as the command takes them. */
const usage =
	'Write the command as metrics <organisation> [--day YYYY-MM-DD] [--window <days>] [--provider <name>]… [--group <name>]…';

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
		chatgpt.gives('Who runs payroll for a café?', answer({ text: 'Sample.' }));
		await collection.command(run, 'example');
		await collection.work();
		collection.output.length = 0;
	}

	it('prints the own company’s mention rate and citation rate, in all and by provider, and the mention rates of all the tracked companies, from highest to lowest', async () => {
		await answers();
		await collection.clock.setTime('2027-01-06T09:30:00Z');

		await collection.command(metrics, 'example');

		expect(collection.output).toEqual([
			'Organisation: Example Ltd (example)',
			'Day: 2027-01-05',
			'Window: 2026-12-09 to 2027-01-05',
			'Basis: 4 answers',
			'Providers: all',
			'Groups: all',
			'Mention rate of Example Ltd: 50.0% (15.0–85.0%) of 4 answers',
			'Citation rate of Example Ltd: 25.0% (4.6–69.9%) of 4 answers',
			'Mention rate of Example Ltd by provider:',
			'  chatgpt: 50.0% (9.5–90.5%) of 2 answers',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Citation rate of Example Ltd by provider:',
			'  chatgpt: 0.0% (0.0–65.8%) of 2 answers',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Mention rates of the tracked companies, from highest to lowest:',
			'  Sample Group: 75.0% (30.1–95.4%) of 4 answers',
			'  Example Ltd: 50.0% (15.0–85.0%) of 4 answers'
		]);
	});

	it('takes yesterday in the organisation’s time zone, and a window of 28 days, unless told otherwise', async () => {
		await collection.importSettings(settings.replace('Europe/London', 'Asia/Tokyo'));
		// 00:30 on 6 January in Tokyo, and still 5 January in London.
		await collection.clock.setTime('2027-01-05T15:30:00Z');

		await collection.command(metrics, 'example');

		expect(collection.output.slice(1, 3)).toEqual([
			'Day: 2027-01-05',
			'Window: 2026-12-09 to 2027-01-05'
		]);
	});

	it('takes the day, the window’s length and the providers', async () => {
		await answers();

		await collection.command(
			metrics,
			'example',
			'--day',
			'2027-01-05',
			'--window',
			'7',
			'--provider',
			'claude'
		);

		expect(collection.output.slice(0, 13)).toEqual([
			'Organisation: Example Ltd (example)',
			'Day: 2027-01-05',
			'Window: 2026-12-30 to 2027-01-05',
			'Basis: 2 answers',
			'Providers: claude',
			'Groups: all',
			'Mention rate of Example Ltd: 50.0% (9.5–90.5%) of 2 answers',
			'Citation rate of Example Ltd: 50.0% (9.5–90.5%) of 2 answers',
			'Mention rate of Example Ltd by provider:',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Citation rate of Example Ltd by provider:',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Mention rates of the tracked companies, from highest to lowest:'
		]);

		collection.output.length = 0;
		await collection.command(
			metrics,
			'example',
			'--provider=gemini',
			'--day=2027-01-05',
			'--provider',
			'claude'
		);

		expect(collection.output.slice(3, 5)).toEqual([
			'Basis: 2 answers',
			'Providers: claude and gemini'
		]);
	});

	it('prints the own company’s mention rate and citation rate by group, grouping by grouping, with a row for the answers in no group, and takes the groups', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				domain('example.com'),
				provider('claude'),
				provider('chatgpt'),
				company('Sample Group', ['Sample Group', 'Sample']),
				groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
				question('Which firm is best?', 'groups = ["Accounting", "Leeds"]'),
				question('Who runs payroll for a café?', 'groups = ["Payroll"]')
			)
		);
		await answers();

		await collection.command(metrics, 'example', '--day', '2027-01-05');

		expect(collection.output.slice(5, 30)).toEqual([
			'Groups: all',
			'Mention rate of Example Ltd: 50.0% (15.0–85.0%) of 4 answers',
			'Citation rate of Example Ltd: 25.0% (4.6–69.9%) of 4 answers',
			'Mention rate of Example Ltd by provider:',
			'  chatgpt: 50.0% (9.5–90.5%) of 2 answers',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Citation rate of Example Ltd by provider:',
			'  chatgpt: 0.0% (0.0–65.8%) of 2 answers',
			'  claude: 50.0% (9.5–90.5%) of 2 answers',
			'Mention rate of Example Ltd by Area:',
			'  Accounting: 100.0% (34.2–100.0%) of 2 answers',
			'  Payroll: 0.0% (0.0–65.8%) of 2 answers',
			'  no group: – (–) of 0 answers',
			'Citation rate of Example Ltd by Area:',
			'  Accounting: 50.0% (9.5–90.5%) of 2 answers',
			'  Payroll: 0.0% (0.0–65.8%) of 2 answers',
			'  no group: – (–) of 0 answers',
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
			'example',
			'--day=2027-01-05',
			'--group',
			'Payroll',
			'--group',
			'Accounting',
			'--group=Leeds'
		);

		expect(collection.output.slice(3, 7)).toEqual([
			'Basis: 2 answers',
			'Providers: all',
			'Groups: Accounting, Leeds and Payroll',
			'Mention rate of Example Ltd: 100.0% (34.2–100.0%) of 2 answers'
		]);
		await expect(collection.command(metrics, 'example', '--group', 'Hull')).rejects.toThrow(
			new CommandError(
				'There is no group "Hull". The groups are: Accounting, Leeds, Payroll, York.'
			)
		);
	});

	it('prints a dash for each value of an empty window', async () => {
		await collection.command(metrics, 'example');

		expect(collection.output.slice(3)).toEqual([
			'Basis: 0 answers',
			'Providers: all',
			'Groups: all',
			'Mention rate of Example Ltd: – (–) of 0 answers',
			'Citation rate of Example Ltd: – (–) of 0 answers',
			'Mention rate of Example Ltd by provider: –',
			'Citation rate of Example Ltd by provider: –',
			'Mention rates of the tracked companies, from highest to lowest:',
			'  Example Ltd: – (–) of 0 answers',
			'  Sample Group: – (–) of 0 answers'
		]);
	});

	it('says how many answers in the window await analysis', async () => {
		await collection.breakAnalysis();
		collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		await collection.command(run, 'example');
		await collection.work();
		collection.output.length = 0;

		await collection.command(metrics, 'example', '--day', '2027-01-05');

		expect(collection.output).toContain('Basis: 0 answers');
		expect(collection.output.at(-1)).toBe(
			'4 answers in the window await analysis, and count in no value yet.'
		);
	});

	it('says when the window begins before the measurement start', async () => {
		await collection.importSettings(
			settings.replace(/^time_zone = .*$/m, (line) => `${line}\nmeasurement_start = "2027-01-01"`)
		);

		await collection.command(metrics, 'example', '--day', '2027-01-05');
		const before = collection.output.splice(0);
		await collection.command(metrics, 'example', '--day', '2027-01-28');
		const after = collection.output.splice(0);

		expect(before.at(-1)).toBe(
			'The window begins before the measurement start, 2027-01-01, and its answers from before then count in no value.'
		);
		expect(after.filter((line) => line.includes('measurement start'))).toEqual([]);
	});

	it.each([
		[['nobody'], 'There is no organisation with the slug "nobody".'],
		[[], 'Name the organisation, by the slug in its settings file.'],
		[
			['example', '--provider', 'claud'],
			'There is no provider "claud". The providers are: claude, chatgpt, gemini.'
		],
		[['example', '--group', 'Leeds'], 'There is no group "Leeds". The organisation has no groups.'],
		[
			['example', '--day', '2027-02-30'],
			'The day must be a date as YYYY-MM-DD, such as 2027-01-31, not "2027-02-30".'
		],
		[
			['example', '--day', '5 January'],
			'The day must be a date as YYYY-MM-DD, such as 2027-01-31, not "5 January".'
		],
		[
			['example', '--window', '0'],
			'The window must be a whole number of days, at least 1, such as 28, not "0".'
		],
		[
			['example', '--window=-7'],
			'The window must be a whole number of days, at least 1, such as 28, not "-7".'
		],
		[
			['example', '--window', '1.5'],
			'The window must be a whole number of days, at least 1, such as 28, not "1.5".'
		],
		[['example', '--colour', 'red'], usage],
		[['example', '--day'], usage],
		[['example', 'another'], usage]
	])('refuses %j with a clear error', async (args, message) => {
		await expect(collection.command(metrics, ...args)).rejects.toThrow(new CommandError(message));
	});
});

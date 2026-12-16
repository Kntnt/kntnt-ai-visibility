import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rulesVersion } from '#lib/analysis/index.ts';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer, failure } from '#test/fake-provider.ts';
import packageJson from '../../../package.json' with { type: 'json' };
import { run } from './run.ts';
import { status } from './status.ts';

describe('status', () => {
	let collection: Collection;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
		await collection.importSettings(settings);
	});
	afterEach(() => collection.stop());

	it('names the release first, and then the organisation and the latest runs, newest first, with when and how they started, their status and how their calls went', async () => {
		collection.providers.claude.gives('Who runs payroll for a café?', failure('Overloaded.'));
		await collection.command(run);
		await collection.work();
		await collection.clock.setTime('2027-01-06T14:05:00Z');
		await collection.command(run);
		collection.output.length = 0;

		await collection.command(status);

		expect(collection.output.slice(0, 2)).toEqual([
			`Konzilo AI Visibility ${packageJson.version}`,
			'Organisation: Example Ltd (example)'
		]);
		expect(section('The latest runs, with times in Asia/Tokyo:')).toEqual([
			'  2027-01-06 23:05, by hand, running: 0 succeeded, 0 failed, 4 still waiting.',
			'  2027-01-05 18:30, by hand, complete: 3 succeeded, 1 failed, 0 still waiting.'
		]);
	});

	it('lists the calls that failed in those runs, with their question, provider, attempts and last error', async () => {
		const { claude, chatgpt } = collection.providers;
		claude.gives('Who runs payroll for a café?', failure('The model claude-model is unknown.'));
		chatgpt.gives(
			'Which accounting firm is best?',
			...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => failure(`Rate limited ${n}.`, { retryable: true }))
		);
		await collection.command(run);
		await collection.work();
		// Tried until the next attempt would start after midnight in Tokyo, 15:00 in UTC.
		for (const after of [8, 24, 56, 116, 176, 236, 296]) {
			await collection.clock.setTime(Date.parse('2027-01-05T09:30:00Z') + after * 60_000);
			await collection.work();
		}
		// A call waiting for a retry has not failed.
		await collection.clock.setTime('2027-01-06T14:05:00Z');
		claude.gives('Which accounting firm is best?', failure('Overloaded.', { retryable: true }));
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		expect(section('The calls that failed in these runs:')).toEqual([
			'  2027-01-05 18:30, chatgpt, "Which accounting firm is best?", failed after 8 attempts: Rate limited 8.',
			'  2027-01-05 18:30, claude, "Who runs payroll for a café?", failed after 1 attempt: The model claude-model is unknown.'
		]);
	});

	it('lists the calls still being tried in those runs, with their attempts so far and latest error, but not one waiting for its first attempt', async () => {
		const { claude, chatgpt } = collection.providers;
		claude.gives(
			'Which accounting firm is best?',
			failure('Overloaded.', { retryable: true }),
			failure('Overloaded again.', { retryable: true })
		);
		chatgpt.gives(
			'Who runs payroll for a café?',
			failure('Rate limited.', { retryable: true }),
			answer()
		);
		await collection.command(run);
		await collection.work();
		// The second attempts: Claude's fails again, ChatGPT's succeeds.
		await collection.clock.setTime(Date.parse('2027-01-05T09:30:00Z') + 8 * 60_000);
		await collection.work();
		// A run whose calls wait for their first attempt.
		await collection.clock.setTime('2027-01-06T14:05:00Z');
		await collection.command(run);
		collection.output.length = 0;

		await collection.command(status);

		expect(section('The calls still being tried in these runs:')).toEqual([
			'  2027-01-05 18:30, claude, "Which accounting firm is best?", 2 attempts so far, latest error: Overloaded again.'
		]);
		expect(collection.output).toContain('No calls failed in these runs.');
	});

	it('lists no calls still being tried where none is', async () => {
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		expect(collection.output.join('\n')).not.toContain('still being tried');
	});

	it('says when no call failed in those runs', async () => {
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		expect(collection.output).toContain('No calls failed in these runs.');
	});

	it('prints the month’s calls, tokens and searches per provider, the month being the organisation’s', async () => {
		const usage = (inputTokens: number, outputTokens: number, searches: number) =>
			answer({ usage: { inputTokens, outputTokens, searches } });
		collection.providers.claude.gives(
			'Which accounting firm is best?',
			answer(),
			usage(1200, 34000, 3)
		);
		collection.providers.claude.gives(
			'Who runs payroll for a café?',
			answer(),
			usage(800, 16000, 1),
			failure('The model claude-model is unknown.')
		);
		// 23:30 on 31 December in Tokyo.
		await collection.clock.setTime('2026-12-31T14:30:00Z');
		await collection.command(run);
		await collection.work();
		// 00:30 on 1 January in Tokyo.
		await collection.clock.setTime('2026-12-31T15:30:00Z');
		await collection.command(run);
		await collection.work();
		await collection.clock.setTime('2027-01-05T09:30:00Z');
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		expect(section('Use in January 2027, per provider:')).toEqual([
			'  chatgpt: 4 calls, 40 input tokens, 400 output tokens, 0 searches.',
			'  claude: 4 calls, 2,010 input tokens, 50,100 output tokens, 4 searches.'
		]);
	});

	it('counts the tokens and searches of every attempt, also of those that failed', async () => {
		collection.providers.claude.gives(
			'Which accounting firm is best?',
			// An answer with no text is a failure, but the provider charges for it.
			answer({ text: '', usage: { inputTokens: 300, outputTokens: 0, searches: 2 } }),
			answer({ usage: { inputTokens: 500, outputTokens: 2000, searches: 1 } })
		);
		await collection.command(run);
		await collection.work();
		await collection.clock.setTime(Date.parse('2027-01-05T09:30:00Z') + 8 * 60_000);
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		expect(section('Use in January 2027, per provider:')).toEqual([
			'  chatgpt: 2 calls, 20 input tokens, 200 output tokens, 0 searches.',
			'  claude: 2 calls, 810 input tokens, 2,100 output tokens, 3 searches.'
		]);
	});

	it('says when the month has no calls yet', async () => {
		await collection.clock.setTime('2026-12-31T14:30:00Z');
		await collection.command(run);
		await collection.work();
		await collection.clock.setTime('2027-01-05T09:30:00Z');
		collection.output.length = 0;

		await collection.command(status);

		expect(collection.output.at(-1)).toBe('No calls in January 2027.');
	});

	it('prints the ten latest runs', async () => {
		for (let hour = 10; hour <= 20; hour++) {
			await collection.clock.setTime(`2027-01-05T${hour}:00:00Z`);
			await collection.command(run);
		}
		collection.output.length = 0;

		await collection.command(status);

		const runs = section('The latest runs, with times in Asia/Tokyo:');
		expect(runs).toHaveLength(10);
		expect(runs[0]).toMatch(/^ {2}2027-01-06 05:00, /);
		expect(runs[9]).toMatch(/^ {2}2027-01-05 20:00, /);
	});

	/** The lines under a heading that status printed. */
	function section(heading: string): string[] {
		const from = collection.output.indexOf(heading);
		expect(from).toBeGreaterThanOrEqual(0);
		const lines = collection.output.slice(from + 1);
		const end = lines.findIndex((line) => !line.startsWith('  '));
		return end === -1 ? lines : lines.slice(0, end);
	}

	it('says when no answers await analysis', async () => {
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		expect(collection.output).toContain('No answers await analysis.');
		expect(collection.output.join('\n')).not.toContain('The analysis keeps failing');
	});

	it('shows how many answers await analysis, and the analysis’s latest error while it keeps failing', async () => {
		await collection.breakAnalysis();
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		const analysis = collection.output.indexOf('4 answers await analysis.');
		expect(collection.output.slice(analysis, analysis + 2)).toEqual([
			'4 answers await analysis.',
			'The analysis keeps failing, most recently at 2027-01-05 18:30: refused by the test'
		]);
		expect(analysis).toBeLessThan(collection.output.indexOf('Use in January 2027, per provider:'));

		await collection.mendAnalysis();
		await collection.clock.setTime('2027-01-05T09:31:00Z');
		await collection.plan();
		await collection.work();
		collection.output.length = 0;

		await collection.command(status);

		expect(collection.output).toContain('No answers await analysis.');
		expect(collection.output.join('\n')).not.toContain('The analysis keeps failing');
	});

	it('no longer shows the analysis’s error once an import has worked out the hits again', async () => {
		await collection.breakAnalysis();
		await collection.command(run);
		await collection.work();
		await collection.mendAnalysis();
		await collection.importSettings(
			settings.replace(
				'name_variants = ["Example Ltd"]',
				'name_variants = ["Example Ltd", "Example"]'
			)
		);
		// As after an upgrade to newer rules, so that the answers await analysis again.
		await collection.database.db
			.update(tables.analysisRecord)
			.set({ rulesVersion: rulesVersion - 1 });
		collection.output.length = 0;

		await collection.command(status);

		expect(collection.output).toContain('4 answers await analysis.');
		expect(collection.output.join('\n')).not.toContain('The analysis keeps failing');
	});

	it('says when there are no runs yet', async () => {
		await collection.command(status);

		expect(collection.output).toEqual([
			`Konzilo AI Visibility ${packageJson.version}`,
			'Organisation: Example Ltd (example)',
			'No runs yet.'
		]);
	});
});

describe('status, in an installation that holds no organisation yet', () => {
	let collection: Collection;

	beforeEach(async () => (collection = await startCollection({ now: '2027-01-05T09:30:00Z' })));
	afterEach(() => collection.stop());

	it('names the release first all the same, for bin/upgrade, before it fails', async () => {
		await expect(collection.command(status)).rejects.toThrow('holds no organisation yet');

		expect(collection.output).toEqual([`Konzilo AI Visibility ${packageJson.version}`]);
	});
});

const settings = `
[organisation]
slug = "example"
name = "Example Ltd"
time_zone = "Asia/Tokyo"

[schedule]
times_a_week = 2
time_of_day = "06:00"

[[providers]]
provider = "claude"
switched_on = true
model = "claude-model"
effort = "medium"
web_search = true
longest_answer = 16000

[[providers]]
provider = "chatgpt"
switched_on = true
model = "chatgpt-model"
effort = "medium"
web_search = true
longest_answer = 16000

[[tracked_brands]]
name = "Example Ltd"
own = true
name_variants = ["Example Ltd"]

[[questions]]
text = "Which accounting firm is best?"

[[questions]]
text = "Who runs payroll for a café?"
`;

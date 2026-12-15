import { setTimeout } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer, failure, FakeProvider, stuck } from '#test/fake-provider.ts';
import { exportCommand } from './commands/export.ts';
import { run } from './commands/run.ts';
import { callQueue } from './queue.ts';

const minutes = (n: number) => n * 60_000;

/** Failures worth retrying, as many as given: `Overloaded 1.`, `Overloaded 2.` and on. */
const overloaded = (n: number) =>
	Array.from({ length: n }, (_, i) => failure(`Overloaded ${i + 1}.`, { retryable: true }));

describe('a call', () => {
	let collection: Collection;
	/** When the run started, unless a test starts it at another time. */
	let start: number;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
		await collection.importSettings(settingsIn('Europe/London'));
		start = collection.clock.now();
	});
	afterEach(() => collection.stop());

	/** How many times the question has been put to claude. */
	const attemptsMade = () => collection.providers.claude.asked.length;

	/** Moves the clock to the time, starts a run by hand then, and lets the worker make its calls. */
	async function startRunAt(time: string) {
		await collection.clock.setTime(time);
		start = Date.parse(time);
		await collection.command(run);
		await collection.work();
	}

	/** Moves the clock to this long after the run started, and lets the worker make the calls due. */
	async function workAt(after: number) {
		await collection.clock.setTime(start + after);
		await collection.work();
	}

	/** Moves the clock to this long after the run started, and lets the worker plan, as it does every minute. */
	async function planAt(after: number) {
		await collection.clock.setTime(start + after);
		await collection.plan();
	}

	describe('that fails with an error worth retrying', () => {
		it('is tried again after eight minutes, and stores one answer when that succeeds', async () => {
			collection.providers.claude.gives(
				'Which firm is best?',
				failure('Overloaded.', { retryable: true }),
				answer({ text: 'Example Ltd.' })
			);

			await collection.command(run);
			await collection.work();

			expect(attemptsMade()).toBe(1);
			expect(await storedCall()).toMatchObject({
				status: 'waiting',
				attempts: 1,
				lastError: 'Overloaded.'
			});
			expect(await storedAnswers()).toEqual([]);

			await workAt(minutes(8) - 1000);
			expect(attemptsMade()).toBe(1);

			await workAt(minutes(8));
			expect(attemptsMade()).toBe(2);
			expect(await storedCall()).toMatchObject({
				status: 'done',
				attempts: 2,
				lastError: 'Overloaded.',
				startedAt: new Date(start + minutes(8)),
				endedAt: new Date(start + minutes(8))
			});
			expect(await storedAnswers()).toEqual(['Example Ltd.']);
			expect(await storedRun()).toBe('complete');
		});
	});

	describe('that keeps failing with an error worth retrying', () => {
		/**
		 * When each attempt after the first is due, after the run started: after
		 * pauses of 8, 16 and 32 minutes, and then of an hour.
		 */
		const dues = [8, 24, 56, 116, 176, 236, 296].map(minutes);

		it.each([
			['Europe/London', '2027-01-05T18:30:00Z'],
			['Asia/Tokyo', '2027-01-05T09:30:00Z']
		])(
			'is tried again after pauses that grow from eight minutes to an hour, until midnight in the organisation’s time zone, %s, and then fails',
			async (timeZone, at) => {
				await collection.importSettings(settingsIn(timeZone));
				collection.providers.claude.gives('Which firm is best?', ...overloaded(9));

				// At 18:30 there, five and a half hours before midnight.
				await startRunAt(at);

				for (const [n, due] of dues.entries()) {
					await workAt(due - 1000);
					expect(attemptsMade()).toBe(n + 1);
					expect(await storedCall()).toMatchObject({ status: 'waiting', attempts: n + 1 });
					expect(await storedRun()).toBe('running');

					await workAt(due);
					expect(attemptsMade()).toBe(n + 2);
				}

				// The next attempt would start at 00:26 there, after midnight.
				expect(await storedCall()).toEqual({
					status: 'failed',
					attempts: 8,
					lastError: 'Overloaded 8.',
					startedAt: new Date(start + minutes(296)),
					endedAt: new Date(start + minutes(296))
				});
				expect(await storedAnswers()).toEqual([]);
				expect(await storedRun()).toBe('complete');

				await workAt(minutes(24 * 60));
				expect(attemptsMade()).toBe(8);
			}
		);

		it('that succeeds after midnight gives an answer that belongs to its run’s day', async () => {
			collection.providers.claude.gives(
				'Which firm is best?',
				...overloaded(3),
				answer({ text: 'Example Ltd.' })
			);

			// The fourth attempt is made at 00:26 on 6 January.
			await startRunAt('2027-01-05T23:30:00Z');
			for (const due of dues.slice(0, 3)) await workAt(due);
			expect(await storedCall()).toMatchObject({ status: 'done', attempts: 4 });

			await collection.clock.setTime('2027-01-07T00:30:00Z');
			await collection.command(
				exportCommand,
				'answers',
				'--format',
				'json',
				'--from',
				'2027-01-05',
				'--to',
				'2027-01-06'
			);
			const { rows } = JSON.parse(Buffer.concat(collection.written).toString('utf8')) as {
				rows: { day: string; time: string; text: string }[];
			};
			expect(rows.map(({ day, time, text }) => ({ day, time, text }))).toEqual([
				{ day: '2027-01-05', time: '2027-01-06T00:26:00.000Z', text: 'Example Ltd.' }
			]);
		});

		it('in a run that started at 23:30 is tried for two hours, past midnight, and then fails', async () => {
			collection.providers.claude.gives('Which firm is best?', ...overloaded(6));

			await startRunAt('2027-01-05T23:30:00Z');
			for (const due of dues.slice(0, 4)) await workAt(due);

			// The next attempt would start at 02:26, more than two hours after the run started.
			expect(attemptsMade()).toBe(5);
			expect(await storedCall()).toMatchObject({
				status: 'failed',
				attempts: 5,
				lastError: 'Overloaded 5.',
				endedAt: new Date(start + minutes(116))
			});
			expect(await storedRun()).toBe('complete');

			await workAt(minutes(24 * 60));
			expect(attemptsMade()).toBe(5);
		});
	});

	it('whose attempt takes too long fails it, and is tried again', async () => {
		await collection.stop();
		const claude = new FakeProvider({ callTime: 5000 });
		collection = await startCollection({
			now: '2027-01-05T09:30:00Z',
			providers: { claude },
			attemptTimeout: 100
		});
		await collection.importSettings(settingsIn('Europe/London'));

		await collection.command(run);
		await collection.work();

		expect(await storedCall()).toMatchObject({
			status: 'waiting',
			attempts: 1,
			lastError: 'The provider gave no answer in time.'
		});
		expect(await storedAnswers()).toEqual([]);
	});

	it('cut short by the worker stopping fails the attempt, and is tried again after a pause', async () => {
		await collection.stop();
		const claude = new FakeProvider({ callTime: 1500 });
		collection = await startCollection({ now: '2027-01-05T09:30:00Z', providers: { claude } });
		await collection.importSettings(settingsIn('Europe/London'));

		await collection.command(run);
		const working = collection.work();
		await vi.waitFor(() => expect(attemptsMade()).toBe(1));
		await collection.restartWorker();
		await working.catch(() => {});
		await collection.work();

		expect(attemptsMade()).toBe(1);
		expect(await storedCall()).toMatchObject({
			status: 'waiting',
			attempts: 1,
			lastError: 'The attempt was cut short, as when the worker stops.'
		});

		await workAt(minutes(8));
		expect(attemptsMade()).toBe(2);
		expect(await storedCall()).toMatchObject({ status: 'done', attempts: 2 });
		expect(await storedAnswers()).toEqual(['An answer to "Which firm is best?".']);
		expect(collection.logged).toEqual([
			'warn calls: The call of "Which firm is best?" to claude for example, in the run started at 2027-01-05 09:30 (Europe/London), failed at attempt 1, and will be tried again in 8 minutes: The attempt was cut short, as when the worker stops.'
		]);

		await workAt(minutes(24 * 60));
		expect(attemptsMade()).toBe(2);
	});

	describe('whose attempt cannot be recorded, as when the database refuses the answer', () => {
		// PostgreSQL stores no text with a null character in it.
		const unstorable = () => answer({ text: 'Example\u0000 Ltd.' });

		it('fails the attempt, and is tried again after a pause, never at once', async () => {
			collection.providers.claude.gives('Which firm is best?', unstorable());

			await collection.command(run);
			await collection.work();

			expect(attemptsMade()).toBe(1);
			const { status, attempts, lastError } = await storedCall();
			expect({ status, attempts }).toEqual({ status: 'waiting', attempts: 1 });
			expect(lastError).toBe(
				'The attempt could not be recorded: invalid byte sequence for encoding "UTF8": 0x00'
			);
			expect(await storedAnswers()).toEqual([]);

			await workAt(minutes(8));
			expect(attemptsMade()).toBe(2);
			expect(await storedCall()).toMatchObject({ status: 'done', attempts: 2 });
			expect(await storedRun()).toBe('complete');
		});

		it('fails for good once its deadline is past, and is logged', async () => {
			collection.providers.claude.gives(
				'Which firm is best?',
				...[1, 2, 3, 4, 5, 6].map(() => unstorable())
			);

			// Two hours before the deadline, which gives it five attempts.
			await startRunAt('2027-01-05T23:30:00Z');
			for (const due of [8, 24, 56, 116].map(minutes)) await workAt(due);

			expect(attemptsMade()).toBe(5);
			expect(await storedCall()).toMatchObject({ status: 'failed', attempts: 5 });
			expect(await storedRun()).toBe('complete');
			expect(collection.logged).toHaveLength(5);
			expect(collection.logged.at(-1)).toMatch(
				/^error calls: The call of "Which firm is best\?" to claude for example, in the run started at 2027-01-05 23:30 \(Europe\/London\), failed at attempt 5, and will not be tried again: The attempt could not be recorded: /
			);
		});
	});

	describe('left running by a worker that crashed in the middle of it', () => {
		beforeEach(async () => {
			collection.providers.claude.gives('Which firm is best?', stuck());
			await collection.command(run);
			const working = collection.work();
			await vi.waitFor(() => expect(attemptsMade()).toBe(1));
			// The call never ends, and nothing is recorded, as if the worker had crashed.
			await collection.restartWorker();
			await working.catch(() => {});
		});
		afterEach(() => collection.providers.claude.release());

		it('fails the attempt once its time is well past, and is tried again after a pause', async () => {
			await planAt(minutes(14));
			await workAt(minutes(14));
			expect(attemptsMade()).toBe(1);
			expect(await storedCall()).toMatchObject({ status: 'running', attempts: 1 });

			await planAt(minutes(15));
			expect(await storedCall()).toMatchObject({
				status: 'waiting',
				attempts: 1,
				lastError: 'The attempt was cut short, as when the worker stops.'
			});

			await workAt(minutes(15 + 8) - 1000);
			expect(attemptsMade()).toBe(1);

			await workAt(minutes(15 + 8));
			expect(attemptsMade()).toBe(2);
			expect(await storedCall()).toMatchObject({ status: 'done', attempts: 2 });
			expect(await storedRun()).toBe('complete');
		});

		it('stores nothing that the cut-short attempt gives after all', async () => {
			await planAt(minutes(15));
			await workAt(minutes(15 + 8));

			collection.providers.claude.release();
			await setTimeout(300);

			expect(await storedAnswers()).toEqual(['An answer to "Which firm is best?".']);
			expect(await storedCall()).toMatchObject({ status: 'done', attempts: 2 });
		});
	});

	it('that gives an answer with no text fails the attempt, and is tried again', async () => {
		collection.providers.claude.gives('Which firm is best?', answer({ text: ' \n' }));

		await collection.command(run);
		await collection.work();

		expect(await storedCall()).toMatchObject({
			status: 'waiting',
			attempts: 1,
			lastError: 'The provider gave an answer with no text.'
		});
		expect(await storedAnswers()).toEqual([]);
	});

	it('stores an answer cut off at its length limit, or a refusal, with the reason it ended', async () => {
		const claude = collection.providers.claude;
		claude.gives(
			'Which firm is best?',
			answer({ text: 'Example Ltd is', finishReason: 'length', rawFinishReason: 'max_tokens' }),
			// A refusal may come with no text at all.
			answer({ text: '', finishReason: 'content-filter', rawFinishReason: 'refusal' })
		);

		await collection.command(run);
		await collection.work();
		await collection.command(run);
		await collection.work();

		const { answer: stored, call } = tables;
		expect(
			await collection.database.db
				.select({
					attempts: call.attempts,
					text: stored.text,
					finishReason: stored.finishReason,
					rawFinishReason: stored.rawFinishReason
				})
				.from(stored)
				.innerJoin(call, eq(call.id, stored.callId))
				.orderBy(stored.text)
		).toEqual([
			{ attempts: 1, text: '', finishReason: 'content-filter', rawFinishReason: 'refusal' },
			{ attempts: 1, text: 'Example Ltd is', finishReason: 'length', rawFinishReason: 'max_tokens' }
		]);
	});

	it('logs each failed attempt in one line, with its provider, question and run, and whether it will be tried again', async () => {
		collection.providers.claude.gives('Which firm is best?', ...overloaded(6));

		await startRunAt('2027-01-05T23:30:00Z');
		for (const due of [8, 24, 56, 116].map(minutes)) await workAt(due);

		const theCall =
			'The call of "Which firm is best?" to claude for example, in the run started at 2027-01-05 23:30 (Europe/London),';
		expect(collection.logged).toEqual([
			`warn calls: ${theCall} failed at attempt 1, and will be tried again in 8 minutes: Overloaded 1.`,
			`warn calls: ${theCall} failed at attempt 2, and will be tried again in 16 minutes: Overloaded 2.`,
			`warn calls: ${theCall} failed at attempt 3, and will be tried again in 32 minutes: Overloaded 3.`,
			`warn calls: ${theCall} failed at attempt 4, and will be tried again in 60 minutes: Overloaded 4.`,
			`error calls: ${theCall} failed at attempt 5, and will not be tried again: Overloaded 5.`
		]);
	});

	describe('whose job is lost from the queue, as one that used up its retries there', () => {
		/** Removes the jobs waiting in claude's queue, as if they were lost. */
		async function loseJobs() {
			const queue = callQueue('claude');
			const jobs = await collection.boss.findJobs(queue, { queued: true });
			expect(jobs).toHaveLength(1);
			await collection.boss.deleteJob(
				queue,
				jobs.map((job) => job.id)
			);
		}

		it('gets a new job from the planner while its deadline is ahead', async () => {
			collection.providers.claude.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
			await collection.command(run);
			await loseJobs();

			await collection.work();
			expect(attemptsMade()).toBe(0);

			await planAt(minutes(1));
			await collection.work();
			expect(attemptsMade()).toBe(1);
			expect(await storedCall()).toMatchObject({ status: 'done', attempts: 1 });
			expect(await storedAnswers()).toEqual(['Example Ltd.']);
			expect(await storedRun()).toBe('complete');
		});

		it('fails with its error once its deadline is past, and its run ends', async () => {
			collection.providers.claude.gives('Which firm is best?', ...overloaded(1));
			await collection.command(run);
			await collection.work();
			await loseJobs();
			collection.logged.length = 0;

			// Midnight in London, at the end of the run's day.
			await planAt(Date.parse('2027-01-06T00:00:00Z') - start);

			expect(attemptsMade()).toBe(1);
			expect(await storedCall()).toEqual({
				status: 'failed',
				attempts: 1,
				lastError: 'The call was lost from the queue and not made.',
				startedAt: new Date(start),
				endedAt: new Date('2027-01-06T00:00:00Z')
			});
			expect(await storedRun()).toBe('complete');
			expect(collection.logged).toEqual([
				'error calls: The call of "Which firm is best?" to claude for example, in the run started at 2027-01-05 09:30 (Europe/London), failed after 1 attempt, and will not be tried again: The call was lost from the queue and not made.'
			]);

			await workAt(minutes(24 * 60));
			expect(attemptsMade()).toBe(1);
		});
	});

	it('whose key the provider refuses fails at its first attempt, and is logged', async () => {
		collection.providers.claude.gives(
			'Which firm is best?',
			failure('HTTP 401: invalid x-api-key')
		);

		await collection.command(run);
		await collection.work();
		await workAt(minutes(24 * 60));

		expect(attemptsMade()).toBe(1);
		expect(await storedCall()).toMatchObject({
			status: 'failed',
			attempts: 1,
			lastError: 'HTTP 401: invalid x-api-key'
		});
		expect(await storedAnswers()).toEqual([]);
		expect(await storedRun()).toBe('complete');
		expect(collection.logged).toEqual([
			'error calls: The call of "Which firm is best?" to claude for example, in the run started at 2027-01-05 09:30 (Europe/London), failed at attempt 1, and will not be tried again: HTTP 401: invalid x-api-key'
		]);
	});

	async function storedCall() {
		const { call } = tables;
		const [stored] = await collection.database.db
			.select({
				status: call.status,
				attempts: call.attempts,
				lastError: call.lastError,
				startedAt: call.startedAt,
				endedAt: call.endedAt
			})
			.from(call)
			.where(eq(call.provider, 'claude'));
		return stored;
	}

	/** The texts of the stored answers. */
	async function storedAnswers() {
		const { answer } = tables;
		const stored = await collection.database.db.select({ text: answer.text }).from(answer);
		return stored.map((a) => a.text);
	}

	/** The status of the run. */
	async function storedRun() {
		const [stored] = await collection.database.db
			.select({ status: tables.run.status })
			.from(tables.run);
		return stored.status;
	}
});

/** The settings of an organisation in the time zone, which asks claude one question. */
const settingsIn = (timeZone: string) => `
[organisation]
slug = "example"
name = "Example Ltd"
time_zone = "${timeZone}"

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

[[tracked_brands]]
name = "Example Ltd"
own = true
name_variants = ["Example Ltd"]

[[questions]]
text = "Which firm is best?"
`;

import { setTimeout } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer, failure, FakeProvider, stuck } from '#test/fake-provider.ts';
import { run } from './commands/run.ts';

const start = Date.parse('2027-01-05T09:30:00Z');
const minutes = (n: number) => n * 60_000;

describe('a call', () => {
	let collection: Collection;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
		await collection.importSettings(settings);
	});
	afterEach(() => collection.stop());

	/** How many times the question has been put to claude. */
	const attemptsMade = () => collection.providers.claude.asked.length;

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

			await collection.command(run, 'example');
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

		it('is tried five times in all, after pauses of 8, 16, 32 and 64 minutes, and then fails', async () => {
			collection.providers.claude.gives(
				'Which firm is best?',
				...[1, 2, 3, 4, 5].map((n) => failure(`Overloaded ${n}.`, { retryable: true }))
			);

			await collection.command(run, 'example');
			await collection.work();

			// When each retry is due, after the run started.
			for (const [n, due] of [minutes(8), minutes(24), minutes(56), minutes(120)].entries()) {
				await workAt(due - 1000);
				expect(attemptsMade()).toBe(n + 1);
				expect(await storedCall()).toMatchObject({ status: 'waiting', attempts: n + 1 });
				expect(await storedRun()).toBe('running');

				await workAt(due);
				expect(attemptsMade()).toBe(n + 2);
			}

			expect(await storedCall()).toEqual({
				status: 'failed',
				attempts: 5,
				lastError: 'Overloaded 5.',
				startedAt: new Date(start + minutes(120)),
				endedAt: new Date(start + minutes(120))
			});
			expect(await storedAnswers()).toEqual([]);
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
		await collection.importSettings(settings);

		await collection.command(run, 'example');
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
		await collection.importSettings(settings);

		await collection.command(run, 'example');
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
		expect(collection.logged).toEqual([]);

		await workAt(minutes(24 * 60));
		expect(attemptsMade()).toBe(2);
	});

	describe('whose attempt cannot be recorded, as when the database refuses the answer', () => {
		// PostgreSQL stores no text with a null character in it.
		const unstorable = () => answer({ text: 'Example\u0000 Ltd.' });

		it('fails the attempt, and is tried again after a pause, never at once', async () => {
			collection.providers.claude.gives('Which firm is best?', unstorable());

			await collection.command(run, 'example');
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

		it('fails for good after its fifth attempt, and is logged', async () => {
			collection.providers.claude.gives(
				'Which firm is best?',
				...[1, 2, 3, 4, 5].map(() => unstorable())
			);

			await collection.command(run, 'example');
			await collection.work();
			for (const due of [minutes(8), minutes(24), minutes(56), minutes(120)]) await workAt(due);

			expect(attemptsMade()).toBe(5);
			expect(await storedCall()).toMatchObject({ status: 'failed', attempts: 5 });
			expect(await storedRun()).toBe('complete');
			expect(collection.logged).toEqual([
				expect.stringMatching(
					/^The call of "Which firm is best\?" to claude for example failed after 5 attempts: The attempt could not be recorded: /
				)
			]);
		});
	});

	describe('left running by a worker that crashed in the middle of it', () => {
		beforeEach(async () => {
			collection.providers.claude.gives('Which firm is best?', stuck());
			await collection.command(run, 'example');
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

		await collection.command(run, 'example');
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

		await collection.command(run, 'example');
		await collection.work();
		await collection.command(run, 'example');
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

	it('that fails its last attempt is logged', async () => {
		collection.providers.claude.gives(
			'Which firm is best?',
			...[1, 2, 3, 4, 5].map((n) => failure(`Overloaded ${n}.`, { retryable: true }))
		);

		await collection.command(run, 'example');
		await collection.work();
		for (const due of [minutes(8), minutes(24), minutes(56)]) await workAt(due);
		expect(collection.logged).toEqual([]);

		await workAt(minutes(120));
		expect(collection.logged).toEqual([
			'The call of "Which firm is best?" to claude for example failed after 5 attempts: Overloaded 5.'
		]);
	});

	it('that fails with an error not worth retrying fails after its first attempt, and is logged', async () => {
		collection.providers.claude.gives(
			'Which firm is best?',
			failure('The model claude-model is unknown.')
		);

		await collection.command(run, 'example');
		await collection.work();
		await workAt(minutes(24 * 60));

		expect(attemptsMade()).toBe(1);
		expect(await storedCall()).toMatchObject({
			status: 'failed',
			attempts: 1,
			lastError: 'The model claude-model is unknown.'
		});
		expect(await storedAnswers()).toEqual([]);
		expect(collection.logged).toEqual([
			'The call of "Which firm is best?" to claude for example failed after 1 attempt: The model claude-model is unknown.'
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

const settings = `
[organisation]
slug = "example"
name = "Example Ltd"
time_zone = "Europe/London"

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

[[tracked_companies]]
name = "Example Ltd"
own = true
name_variants = ["Example Ltd"]

[[questions]]
text = "Which firm is best?"
`;

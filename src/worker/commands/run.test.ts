import { eq, sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer, failure, FakeProvider } from '#test/fake-provider.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';
import { run } from './run.ts';

describe('run', () => {
	let collection: Collection;

	beforeEach(async () => (collection = await startCollection({ now: '2027-01-05T09:30:00Z' })));
	afterEach(() => collection.stop());

	const asked = (provider: string) =>
		collection.providers[provider].asked.map((a) => a.question).sort();

	it('puts every active question to every provider switched on, once, through the worker', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude'),
				provider('chatgpt'),
				provider('gemini', { switched_on: 'false' }),
				question('Which accounting firm is best?'),
				question('Who runs payroll for a café?'),
				question('What does payroll cost?', 'paused = true'),
				question('Which bank suits a bakery?')
			)
		);
		// Left out of the file, so archived.
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude'),
				provider('chatgpt'),
				provider('gemini', { switched_on: 'false' }),
				question('Which accounting firm is best?'),
				question('Who runs payroll for a café?'),
				question('What does payroll cost?', 'paused = true')
			)
		);

		await collection.command(run);

		expect(collection.output).toEqual([
			'Started a run by hand for Example Ltd (example): 4 calls, 2 active questions to 2 providers switched on.'
		]);
		expect(asked('claude')).toEqual([]);

		await collection.work();

		const active = ['Which accounting firm is best?', 'Who runs payroll for a café?'];
		expect(asked('claude')).toEqual(active);
		expect(asked('chatgpt')).toEqual(active);
		expect(asked('gemini')).toEqual([]);
	});

	it('asks with the organisation’s settings for the provider', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude', { model: '"claude-model-5"' }),
				question('Which firm is best?')
			)
		);

		await collection.command(run);
		await collection.work();

		expect(collection.providers.claude.asked).toEqual([
			{
				question: 'Which firm is best?',
				settings: {
					provider: 'claude',
					switchedOn: true,
					model: 'claude-model-5',
					effort: 'medium',
					webSearch: true,
					country: 'GB',
					longestAnswer: 16000
				}
			}
		]);
	});

	it('stores an answer with all the provider gave and the settings it was asked with, and marks the call done', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude', { model: '"claude-model-5"' }),
				question('Which firm is best?')
			)
		);
		collection.providers.claude.gives(
			'Which firm is best?',
			answer({
				text: 'Example Ltd is often named.',
				sourceReferences: [
					{ title: 'The best firms', url: 'https://a.example/best' },
					{ title: null, url: 'https://b.example/' }
				],
				modelAskedFor: 'claude-model-5',
				modelThatAnswered: 'claude-model-5-20270101',
				finishReason: 'length',
				rawFinishReason: 'max_tokens',
				usage: { inputTokens: 12, outputTokens: 345, searches: 2 },
				rawResponses: [{ id: 'msg_1' }, { id: 'msg_2', stop_reason: 'max_tokens' }]
			})
		);

		await collection.command(run);
		await collection.work();

		const at = new Date('2027-01-05T09:30:00Z');
		expect(await storedAnswers()).toEqual([
			{
				question: 'Which firm is best?',
				provider: 'claude',
				answer: {
					id: expect.any(String) as string,
					callId: expect.any(String) as string,
					modelAskedFor: 'claude-model-5',
					modelThatAnswered: 'claude-model-5-20270101',
					effort: 'medium',
					webSearch: true,
					country: 'GB',
					longestAnswer: 16000,
					askedAt: at,
					answeredAt: at,
					text: 'Example Ltd is often named.',
					sourceReferences: [
						{ title: 'The best firms', url: 'https://a.example/best' },
						{ title: null, url: 'https://b.example/' }
					],
					finishReason: 'length',
					rawFinishReason: 'max_tokens',
					inputTokens: 12,
					outputTokens: 345,
					searches: 2,
					rawResponses: [{ id: 'msg_1' }, { id: 'msg_2', stop_reason: 'max_tokens' }]
				}
			}
		]);
		expect(await storedCalls()).toEqual([
			{
				question: 'Which firm is best?',
				provider: 'claude',
				status: 'done',
				attempts: 1,
				lastError: null,
				startedAt: at,
				endedAt: at,
				inputTokens: 12,
				outputTokens: 345,
				searches: 2
			}
		]);
	});

	it('stores the text each call asks, and asks it, even when the question’s text has changed since the run started', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude'),
				question('Which firm is best for a smal business?'),
				question('Who does payroll?')
			)
		);

		await collection.command(run);
		// As a correction would, which the call, already waiting, does not ask.
		const { question: questions } = tables;
		await collection.database.db
			.update(questions)
			.set({ text: 'Which firm is best for a small business?' })
			.where(eq(questions.text, 'Which firm is best for a smal business?'));
		await collection.work();

		expect(asked('claude')).toEqual([
			'Which firm is best for a smal business?',
			'Who does payroll?'
		]);
		expect(await askedAs()).toEqual([
			{
				question: 'Which firm is best for a small business?',
				asked: 'Which firm is best for a smal business?'
			},
			{ question: 'Who does payroll?', asked: 'Who does payroll?' }
		]);
	});

	it('marks a failed call failed with its error, and stores no answer', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		collection.providers.claude.gives(
			'Which firm is best?',
			failure('The model claude-model is unknown.')
		);

		await collection.command(run);
		await collection.work();

		expect(await storedAnswers()).toEqual([]);
		expect(await storedCalls()).toEqual([
			{
				question: 'Which firm is best?',
				provider: 'claude',
				status: 'failed',
				attempts: 1,
				lastError: 'The model claude-model is unknown.',
				startedAt: new Date('2027-01-05T09:30:00Z'),
				endedAt: new Date('2027-01-05T09:30:00Z'),
				inputTokens: 0,
				outputTokens: 0,
				searches: 0
			}
		]);
	});

	it('never marks a call done without storing its answer', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		// The database refuses to store a part of a token.
		const usage = { inputTokens: 1.5, outputTokens: 100, searches: 0 };
		collection.providers.claude.gives('Which firm is best?', answer({ usage }));

		await collection.command(run);
		await collection.work();

		const done = (await storedCalls()).filter((c) => c.status === 'done');
		expect(done.length).toBe((await storedAnswers()).length);
	});

	it('marks the run complete when none of its calls is waiting or running', async () => {
		await collection.importSettings(
			settingsFile(
				{},
				provider('claude'),
				question('Which firm is best?'),
				question('Who does payroll?')
			)
		);
		collection.providers.claude.gives('Who does payroll?', failure('Overloaded.'));

		await collection.command(run);
		expect(await storedRuns()).toEqual([expect.objectContaining({ status: 'running' })]);

		await collection.work();
		expect(await storedRuns()).toEqual([expect.objectContaining({ status: 'complete' })]);
	});

	it('marks a run with nothing to ask complete at once', async () => {
		await collection.importSettings(settingsFile({}, provider('claude')));

		await collection.command(run);

		expect(collection.output).toEqual([
			'Started a run by hand for Example Ltd (example): 0 calls, 0 active questions to 1 provider switched on.'
		]);
		expect(await storedRuns()).toEqual([expect.objectContaining({ status: 'complete' })]);
	});

	it('makes no more calls to a provider at once than its limit allows', async () => {
		await collection.stop();
		const claude = new FakeProvider({ concurrency: 2, callTime: 50 });
		const chatgpt = new FakeProvider({ concurrency: 3, callTime: 50 });
		collection = await startCollection({
			now: '2027-01-05T09:30:00Z',
			providers: { claude, chatgpt }
		});
		const questions = ['A?', 'B?', 'C?', 'D?', 'E?', 'F?', 'G?'].map((text) => question(text));
		await collection.importSettings(
			settingsFile({}, provider('claude'), provider('chatgpt'), ...questions)
		);

		await collection.command(run);
		await collection.work();

		expect(claude.asked).toHaveLength(7);
		expect(claude.mostAtOnce).toBe(2);
		expect(chatgpt.asked).toHaveLength(7);
		expect(chatgpt.mostAtOnce).toBe(3);
	});

	it('stores times in UTC, and gives the run the day in the organisation’s time zone', async () => {
		await collection.stop();
		// 20:00 on 5 January in UTC is 09:00 on 6 January in Auckland.
		collection = await startCollection({ now: '2027-01-05T20:00:00Z' });
		await collection.importSettings(
			settingsFile(
				{ timeZone: 'Pacific/Auckland' },
				provider('claude'),
				question('Which firm is best?')
			)
		);

		await collection.command(run);
		await collection.work();

		const at = new Date('2027-01-05T20:00:00Z');
		expect(await storedRuns()).toEqual([
			{ trigger: 'hand', day: '2027-01-06', startedAt: at, status: 'complete' }
		]);
		const [{ answer: stored }] = await storedAnswers();
		expect([stored.askedAt, stored.answeredAt]).toEqual([at, at]);
	});

	it('refuses any change to a stored answer', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		await collection.command(run);
		await collection.work();

		const [{ answer: stored }] = await storedAnswers();

		const change = collection.database.db.update(tables.answer).set({ text: 'Another answer.' });

		await expect(change).rejects.toMatchObject({
			cause: {
				code: '23001',
				message: `An answer cannot be changed once it is stored (answer ${stored.id}).`
			}
		});
		const [{ answer: after }] = await storedAnswers();
		expect(after.text).toBe('An answer to "Which firm is best?".');
	});

	it('refuses to remove a stored answer, one by one or all at once', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		await collection.command(run);
		await collection.work();
		const { db } = collection.database;
		const refused = {
			cause: { code: '23001', message: 'An answer cannot be removed once it is stored.' }
		};

		await expect(db.delete(tables.answer)).rejects.toMatchObject(refused);
		await expect(db.execute(sql`truncate answer cascade`)).rejects.toMatchObject(refused);
		await expect(db.execute(sql`truncate run cascade`)).rejects.toMatchObject(refused);
		expect(await storedAnswers()).toHaveLength(1);
	});

	describe('notes a change of the model a provider reports', () => {
		it('with a dated change record, made by the provider', async () => {
			await collection.importSettings(
				settingsFile({}, provider('claude'), provider('chatgpt'), question('Which firm is best?'))
			);
			const claude = collection.providers.claude;
			claude.gives('Which firm is best?', answer({ modelThatAnswered: 'claude-model-20270101' }));
			await collection.command(run);
			await collection.work();

			await collection.clock.setTime('2027-01-06T09:30:00Z');
			claude.gives('Which firm is best?', answer({ modelThatAnswered: 'claude-model-20270106' }));
			await collection.command(run);
			await collection.work();

			expect(await modelChanges()).toEqual([
				{
					recordedAt: new Date('2027-01-06T09:30:00Z'),
					change: 'reported',
					item: { provider: 'claude' },
					before: 'claude-model-20270101',
					after: 'claude-model-20270106',
					madeBy: { by: 'provider' },
					description: null
				}
			]);
		});

		it('but not when the model is the same as before', async () => {
			await collection.importSettings(
				settingsFile({}, provider('claude'), question('Which firm is best?'))
			);
			await collection.command(run);
			await collection.work();
			await collection.command(run);
			await collection.work();

			expect(await modelChanges()).toEqual([]);
		});

		it('once, when several answers report the new model at once', async () => {
			const texts = ['A?', 'B?', 'C?', 'D?'];
			await collection.importSettings(
				settingsFile({}, provider('claude'), ...texts.map((text) => question(text)))
			);
			await collection.command(run);
			await collection.work();

			for (const text of texts) {
				collection.providers.claude.gives(text, answer({ modelThatAnswered: 'claude-model-2' }));
			}
			await collection.command(run);
			await collection.work();

			expect(await modelChanges()).toEqual([
				expect.objectContaining({ before: 'claude-model', after: 'claude-model-2' })
			]);
		});

		it('in a job of its own, which is logged when it fails, and leaves the answer stored and the call done', async () => {
			await collection.importSettings(
				settingsFile({}, provider('claude'), question('Which firm is best?'))
			);
			await collection.database.db.execute(sql`
				create function refuse_note() returns trigger language plpgsql as $$
					begin raise exception 'refused by the test'; end
				$$;
				create trigger refuse_note before update on provider_setting
					execute function refuse_note();
			`);

			await collection.command(run);
			await collection.work();

			expect(await storedAnswers()).toHaveLength(1);
			expect(await storedCalls()).toEqual([
				expect.objectContaining({ status: 'done', attempts: 1, lastError: null })
			]);
			expect(await storedRuns()).toEqual([expect.objectContaining({ status: 'complete' })]);
			expect(collection.logged).toEqual([
				'warn notes: The model that claude reported for example could not be noted: refused by the test'
			]);
		});
	});

	/** The change records of the model a provider reports, as stored. */
	async function modelChanges() {
		const { changeRecord } = tables;
		return collection.database.db
			.select({
				recordedAt: changeRecord.recordedAt,
				change: changeRecord.change,
				item: changeRecord.item,
				before: changeRecord.before,
				after: changeRecord.after,
				madeBy: changeRecord.madeBy,
				description: changeRecord.description
			})
			.from(changeRecord)
			.where(eq(changeRecord.kind, 'model'));
	}

	async function storedRuns() {
		const { run } = tables;
		return collection.database.db
			.select({ trigger: run.trigger, day: run.day, startedAt: run.startedAt, status: run.status })
			.from(run)
			.orderBy(run.startedAt);
	}

	/** The stored answers, each with the question and the provider of its call. */
	async function storedAnswers() {
		const { answer, call, question } = tables;
		return collection.database.db
			.select({ question: question.text, provider: call.provider, answer })
			.from(answer)
			.innerJoin(call, eq(call.id, answer.callId))
			.innerJoin(question, eq(question.id, call.questionId))
			.orderBy(question.text, call.provider);
	}

	/** The calls, each with its question's text now and the text it asked. */
	async function askedAs() {
		const { call, question } = tables;
		return collection.database.db
			.select({ question: question.text, asked: call.questionText })
			.from(call)
			.innerJoin(question, eq(question.id, call.questionId))
			.orderBy(question.text);
	}

	/** The calls, each with its question. */
	async function storedCalls() {
		const { call, question } = tables;
		return collection.database.db
			.select({
				question: question.text,
				provider: call.provider,
				status: call.status,
				attempts: call.attempts,
				lastError: call.lastError,
				startedAt: call.startedAt,
				endedAt: call.endedAt,
				inputTokens: call.inputTokens,
				outputTokens: call.outputTokens,
				searches: call.searches
			})
			.from(call)
			.innerJoin(question, eq(question.id, call.questionId))
			.orderBy(question.text, call.provider);
	}
});

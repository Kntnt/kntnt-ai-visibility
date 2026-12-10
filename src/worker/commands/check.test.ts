import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { answer, failure } from '#test/fake-provider.ts';
import { CommandError } from '../command.ts';
import { check } from './check.ts';

const settings = `
[organisation]
slug = "example"
name = "Example Ltd"
time_zone = "Europe/London"

[schedule]
times_a_week = 2
time_of_day = "06:00"

[[tracked_companies]]
name = "Example Ltd"
own = true
name_variants = ["Example Ltd"]

[[providers]]
provider = "claude"
switched_on = true
model = "claude-model-5"
effort = "medium"
web_search = true
location = "GB"
longest_answer = 16000

[[providers]]
provider = "chatgpt"
switched_on = true
model = "chatgpt-model-6"
effort = "low"
web_search = false
longest_answer = 8000

[[providers]]
provider = "gemini"
switched_on = false
model = "gemini-model-4"
effort = "medium"
web_search = true
longest_answer = 16000

[[questions]]
text = "Which firm is best?"
`;

/** The question the fake providers ask in a check. */
const checkQuestion = 'What is the capital of the United Kingdom?';

describe('check', () => {
	let collection: Collection;
	let folder: string;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
		await collection.importSettings(settings);
		folder = await mkdtemp(join(tmpdir(), 'check-'));
	});
	afterEach(async () => {
		await collection.stop();
		await rm(folder, { recursive: true });
	});

	it('makes one call to each provider switched on, and prints what came back', async () => {
		collection.providers.claude.gives(
			checkQuestion,
			answer({
				modelThatAnswered: 'claude-model-5-20270101',
				sourceReferences: [
					{ title: 'London', url: 'https://a.example/london' },
					{ title: null, url: 'https://b.example/' }
				],
				finishReason: 'stop',
				rawFinishReason: 'end_turn',
				usage: { inputTokens: 10, outputTokens: 20, searches: 2 }
			})
		);
		collection.providers.chatgpt.gives(
			checkQuestion,
			answer({
				modelThatAnswered: 'chatgpt-model-6',
				finishReason: 'length',
				rawFinishReason: null,
				usage: { inputTokens: 10, outputTokens: 20, searches: 0 }
			})
		);

		await collection.command(check, 'example');

		expect(collection.output).toEqual([
			'Checking the providers switched on for Example Ltd (example):',
			`chatgpt, asking chatgpt-model-6 "${checkQuestion}"`,
			'  The model that answered: chatgpt-model-6',
			'  Searched: no',
			'  Source references: none',
			'  Ended: length',
			`claude, asking claude-model-5 "${checkQuestion}"`,
			'  The model that answered: claude-model-5-20270101',
			'  Searched: yes, 2 times',
			'  Source references:',
			'    1. London <https://a.example/london>',
			'    2. <https://b.example/>',
			'  Ended: stop (end_turn)'
		]);
		expect(collection.providers.gemini.asked).toEqual([]);
	});

	it('prints where each of a provider’s redirects led, or that it could not be followed', async () => {
		collection.providers.claude.gives(
			checkQuestion,
			answer({
				sourceReferences: [
					{
						title: 'a.example',
						url: 'https://redirect.example/1',
						redirect: { followed: true, finalUrl: 'https://a.example/london' }
					},
					{ title: 'b.example', url: 'https://redirect.example/2', redirect: { followed: false } }
				]
			})
		);

		await collection.command(check, 'example');

		expect(collection.output).toEqual(
			expect.arrayContaining([
				'    1. a.example <https://redirect.example/1>, which led to <https://a.example/london>',
				'    2. b.example <https://redirect.example/2>, a redirect that could not be followed'
			])
		);
	});

	it('prints a failure and whether a later attempt may succeed, and fails', async () => {
		collection.providers.claude.gives(
			checkQuestion,
			failure('The provider answered with HTTP 401: invalid x-api-key')
		);
		collection.providers.chatgpt.gives(
			checkQuestion,
			failure('The provider answered with HTTP 529: Overloaded', { retryable: true })
		);

		const checking = collection.command(check, 'example');

		await expect(checking).rejects.toThrow(
			new CommandError('The check failed for 2 of 2 providers.')
		);
		expect(collection.output).toEqual([
			'Checking the providers switched on for Example Ltd (example):',
			`chatgpt, asking chatgpt-model-6 "${checkQuestion}"`,
			'  Failed, and a later attempt may succeed: The provider answered with HTTP 529: Overloaded',
			`claude, asking claude-model-5 "${checkQuestion}"`,
			'  Failed, and retrying will not help: The provider answered with HTTP 401: invalid x-api-key'
		]);
	});

	it('writes nothing to the database', async () => {
		const { db } = collection.database;

		// In a read-only transaction, any write fails.
		await db.transaction(async (tx) => {
			await tx.execute(sql`set transaction read only`);
			await check({ ...collection.context, db: tx as unknown as typeof db }, ['example']);
		});

		expect(collection.output).toContain(`claude, asking claude-model-5 "${checkQuestion}"`);
	});

	it('saves the exchanges of each call to a file of its own in a folder', async () => {
		collection.providers.claude.gives(
			checkQuestion,
			answer({ rawResponses: [{ id: 'msg_1', stop_reason: 'end_turn' }] })
		);
		const saveTo = join(folder, 'recordings');

		await collection.command(check, 'example', '--save', saveTo);

		expect((await readdir(saveTo)).sort()).toEqual(['chatgpt.json', 'claude.json']);
		expect(JSON.parse(await readFile(join(saveTo, 'claude.json'), 'utf8'))).toEqual({
			provider: 'claude',
			recordedAt: '2027-01-05T09:30:00.000Z',
			question: checkQuestion,
			settings: {
				provider: 'claude',
				switchedOn: true,
				model: 'claude-model-5',
				effort: 'medium',
				webSearch: true,
				location: 'GB',
				longestAnswer: 16000
			},
			exchanges: [
				{
					request: {
						method: 'POST',
						url: 'https://provider.example/ask',
						body: { question: checkQuestion }
					},
					response: {
						status: 200,
						headers: { 'content-type': 'application/json' },
						body: { id: 'msg_1', stop_reason: 'end_turn' }
					}
				}
			]
		});
		expect(collection.output).toContain(
			`  Saved the raw responses to ${join(saveTo, 'claude.json')}`
		);
	});

	it('says so when no provider is switched on', async () => {
		await collection.importSettings(
			settings.replaceAll('switched_on = true', 'switched_on = false')
		);

		await collection.command(check, 'example');

		expect(collection.output).toEqual(['No provider is switched on for Example Ltd (example).']);
	});

	it('asks for the folder when --save names none', async () => {
		await expect(collection.command(check, 'example', '--save')).rejects.toThrow(
			new CommandError('Give the folder to save the raw responses in, as --save <folder>.')
		);
	});
});

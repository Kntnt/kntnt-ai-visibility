import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { call, organisation } from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';
import { CommandError } from './command.ts';
import { check } from './commands/check.ts';
import { run } from './commands/run.ts';
import { status } from './commands/status.ts';
import type { KeySource } from './keys.ts';
import { review, save } from './settings/review-and-save.ts';

// The API keys at the commands' seam: the worker's calls and `check` use a
// key entered in Settings, looked up as each call is made, while a key in
// `.env` wins, and a stored key that can't be read fails the call.

const secret = 'a key secret of at least 32 characters';
const changedSecret = 'the key secret after it was changed, long enough';
const unreadable =
	'The API key saved in Settings can’t be read, since the key secret has changed or is missing. Enter the key again in Settings.';

describe('the API keys', () => {
	let collection: Collection;
	afterEach(() => collection.stop());

	/** Starts the collection with this environment, and imports Claude and ChatGPT, switched on, and a question. */
	async function startWith(env: Record<string, string | undefined>) {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z', env });
		await collection.importSettings(
			settingsFile({}, provider('claude'), provider('chatgpt'), question('Which firm is best?'))
		);
	}

	/** Enters a key for the provider in Settings, as the settings module saves it, with the keys' source given. */
	async function enterKey(name: string, key: string, keys: KeySource = { env: {}, secret }) {
		const { db } = collection.database;
		const [{ id: organisationId }] = await db.select({ id: organisation.id }).from(organisation);
		const asked = {
			organisationId,
			edits: [{ edit: 'api-key' as const, provider: name, key }],
			providers: collection.providers,
			keys
		};
		const { fingerprint } = await review(db, asked);
		const saved = await save(db, {
			...asked,
			madeBy: { by: 'user', id: 'user-ada', name: 'Ada Lovelace' },
			at: new Date(collection.clock.now()),
			fingerprint
		});
		expect(saved.saved).toBe(true);
	}

	/** Starts a run by hand, lets the worker make its calls, and gives the key each provider was asked with. */
	async function keysOfARun(): Promise<Record<string, (string | undefined)[]>> {
		for (const fake of Object.values(collection.providers)) fake.asked.length = 0;
		await collection.command(run);
		await collection.work();
		return keysAsked();
	}

	/** The key each provider has been asked with, since it was last asked. */
	function keysAsked(): Record<string, (string | undefined)[]> {
		return Object.fromEntries(
			Object.entries(collection.providers).map(([name, fake]) => [
				name,
				fake.asked.map((a) => a.apiKey)
			])
		);
	}

	/** Runs `check`, and gives the key each provider was asked with, and whether the check failed. */
	async function keysOfACheck() {
		for (const fake of Object.values(collection.providers)) fake.asked.length = 0;
		const failed = await collection.command(check).then(
			() => false,
			(error: unknown) => error instanceof CommandError
		);
		return { keys: keysAsked(), failed };
	}

	it('the worker and `check` ask with a key entered in Settings, from the next call on, with no restart', async () => {
		await startWith({ AI_VISIBILITY_KEY_SECRET: secret });
		await enterKey('claude', 'sk-ant-first');

		expect(await keysOfARun()).toEqual({
			claude: ['sk-ant-first'],
			chatgpt: [undefined],
			gemini: []
		});
		expect((await keysOfACheck()).keys).toEqual({
			claude: ['sk-ant-first'],
			chatgpt: [undefined],
			gemini: []
		});

		await enterKey('claude', 'sk-ant-second');

		expect((await keysOfARun()).claude).toEqual(['sk-ant-second']);
		expect((await keysOfACheck()).keys.claude).toEqual(['sk-ant-second']);
	});

	it('ask with the key in `.env` where there is one, which wins over the key entered', async () => {
		await startWith({
			AI_VISIBILITY_KEY_SECRET: secret,
			AI_VISIBILITY_CLAUDE_API_KEY: 'sk-ant-in-env',
			AI_VISIBILITY_CHATGPT_API_KEY: 'sk-proj-in-env'
		});
		// Entered before the key was put in `.env`.
		await enterKey('claude', 'sk-ant-entered');

		expect(await keysOfARun()).toEqual({
			claude: ['sk-ant-in-env'],
			chatgpt: ['sk-proj-in-env'],
			gemini: []
		});
		expect((await keysOfACheck()).keys).toEqual({
			claude: ['sk-ant-in-env'],
			chatgpt: ['sk-proj-in-env'],
			gemini: []
		});
	});

	describe('fail a call whose stored key can’t be read, without asking, and say why', () => {
		it.each([
			{ since: 'the key secret has changed', env: { AI_VISIBILITY_KEY_SECRET: changedSecret } },
			{ since: 'the key secret is missing', env: {} }
		])('since $since', async ({ env }) => {
			await startWith(env);
			await enterKey('claude', 'sk-ant-entered');

			const keys = await keysOfARun();

			expect(keys).toEqual({ claude: [], chatgpt: [undefined], gemini: [] });
			const calls = await collection.database.db
				.select({ status: call.status, lastError: call.lastError, attempts: call.attempts })
				.from(call)
				.where(eq(call.provider, 'claude'));
			expect(calls).toEqual([{ status: 'failed', lastError: unreadable, attempts: 1 }]);
			await collection.command(status);
			expect(collection.output).toContain(
				`  2027-01-05 09:30, claude, "Which firm is best?", failed after 1 attempt: ${unreadable}`
			);

			collection.output.length = 0;
			const checked = await keysOfACheck();

			expect(checked).toEqual({
				keys: { claude: [], chatgpt: [undefined], gemini: [] },
				failed: true
			});
			expect(collection.output).toContain(`  Failed, and retrying will not help: ${unreadable}`);
		});
	});
});

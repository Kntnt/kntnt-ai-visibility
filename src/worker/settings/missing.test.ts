import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, inject, it } from 'vitest';
import { addOrganisation, createTestDatabase, type TestDatabase } from '#test/database.ts';
import { FakeProvider } from '#test/fake-provider.ts';
import type { KeySource } from '../keys.ts';
import { keyVariable } from '../providers.ts';
import type { Edit, ProviderValues } from '#lib/settings/edits.ts';
import { readMissing } from './missing.ts';
import { review, save } from './review-and-save.ts';

// What the settings still lack for the Overview's note, seen from the
// outside: settings built from empty with the settings module, as Settings
// saves them, against a real PostgreSQL.

/** A provider's settings, switched on, as a new card has them. */
const claude: ProviderValues = {
	switchedOn: true,
	model: 'claude-model',
	effort: 'medium',
	webSearch: true,
	country: 'GB',
	longestAnswer: 16000
};

const secret = 'a key secret of at least 32 characters';
const noKeys: KeySource = { env: {}, secret };
const claudeInEnv: KeySource = { env: { [keyVariable('claude')]: 'sk-in-env-1234' }, secret };

describe('what the settings lack', () => {
	let database: TestDatabase;
	let organisationId: string;
	const providers = { claude: new FakeProvider(), chatgpt: new FakeProvider() };

	beforeEach(async () => {
		database = await createTestDatabase(inject('postgresUrl'));
		// As `link` makes it: an organisation, and no other settings.
		organisationId = await addOrganisation(database.db, 'example');
	});
	afterEach(() => database.drop());

	/** Saves the edits as Settings does, after a review, with the keys' source given. */
	async function saveEdits(edits: Edit[], keys = noKeys): Promise<void> {
		const asked = { organisationId, edits, providers, keys };
		const { fingerprint, errors } = await review(database.db, asked);
		expect(errors).toEqual([]);
		const madeBy = { by: 'user', id: 'user-ada', name: 'Ada Lovelace' } as const;
		const at = new Date('2027-01-05T09:30:00Z');
		const saved = await save(database.db, { ...asked, madeBy, at, fingerprint });
		expect(saved.saved).toBe(true);
	}

	/** What the settings lack now, with the keys' source given. */
	function missing(keys = noKeys) {
		return readMissing(database.db, organisationId, keys);
	}

	it('is everything, in the order of Settings, for an organisation that `link` made', async () => {
		expect(await missing()).toEqual(['schedule', 'provider', 'own-brand', 'question']);
	});

	it('is less and less as the settings are filled in, in any order, until it is nothing', async () => {
		await saveEdits([
			{
				edit: 'add-question',
				id: randomUUID(),
				text: 'Which firm is best?',
				status: 'active',
				groups: []
			}
		]);
		expect(await missing()).toEqual(['schedule', 'provider', 'own-brand']);

		await saveEdits([
			{
				edit: 'add-tracked-brand',
				id: randomUUID(),
				name: 'Example Ltd',
				nameVariants: ['Example Ltd']
			}
		]);
		expect(await missing()).toEqual(['schedule', 'provider']);

		await saveEdits([
			{ edit: 'add-provider', provider: 'claude', values: claude },
			{ edit: 'api-key', provider: 'claude', key: 'sk-ant-entered-in-settings-7f3a' }
		]);
		expect(await missing()).toEqual(['schedule']);

		await saveEdits([{ edit: 'schedule', set: { timesAWeek: 2, timeOfDay: '06:00' } }]);
		expect(await missing()).toEqual([]);
	});

	describe('a provider', () => {
		it('switched on with no key anywhere', async () => {
			await saveEdits([{ edit: 'add-provider', provider: 'claude', values: claude }]);

			expect(await missing()).toContain('provider');
		});

		it('not where it is switched on with a key in `.env`', async () => {
			await saveEdits([{ edit: 'add-provider', provider: 'claude', values: claude }], claudeInEnv);

			expect(await missing(claudeInEnv)).not.toContain('provider');
		});

		it('switched off, even with a key in `.env`', async () => {
			await saveEdits(
				[{ edit: 'add-provider', provider: 'claude', values: { ...claude, switchedOn: false } }],
				claudeInEnv
			);

			expect(await missing(claudeInEnv)).toContain('provider');
		});

		it('whose key saved in Settings can’t be read, since the key secret has changed', async () => {
			await saveEdits([
				{ edit: 'add-provider', provider: 'claude', values: claude },
				{ edit: 'api-key', provider: 'claude', key: 'sk-ant-entered-in-settings-7f3a' }
			]);
			const changed: KeySource = {
				env: {},
				secret: 'the key secret after it was changed, long enough'
			};

			expect(await missing(changed)).toContain('provider');
			expect(await missing({ env: {}, secret: undefined })).toContain('provider');
		});

		it('not where one of several switched on has a key', async () => {
			await saveEdits(
				[
					{ edit: 'add-provider', provider: 'chatgpt', values: claude },
					{ edit: 'add-provider', provider: 'claude', values: claude }
				],
				claudeInEnv
			);

			expect(await missing(claudeInEnv)).not.toContain('provider');
		});
	});

	describe('an active question', () => {
		it('where the only question is paused', async () => {
			await saveEdits([
				{
					edit: 'add-question',
					id: randomUUID(),
					text: 'Which firm is best?',
					status: 'paused',
					groups: []
				}
			]);

			expect(await missing()).toContain('question');
		});

		it('where the only question is archived', async () => {
			const id = randomUUID();
			await saveEdits([
				{ edit: 'add-question', id, text: 'Which firm is best?', status: 'active', groups: [] }
			]);
			await saveEdits([{ edit: 'archive-question', id }]);

			expect(await missing()).toContain('question');
		});
	});
});

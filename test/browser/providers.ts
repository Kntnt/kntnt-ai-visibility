import { eq, sql } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import { changeRecord, organisation, providerSetting } from '#lib/server/db/schema.ts';
import { providers } from '../../src/worker/providers.ts';
import type { Edit, ProviderValues } from '../../src/worker/settings/edits.ts';
import { review, save } from '../../src/worker/settings/review-and-save.ts';
import type { TestDatabase } from '../database.ts';
import { keyPlaying } from './playback-server.ts';

// The settings that the browser tests of Settings' Providers start from, in
// the template `providers`: Example Ltd, made by the set-up page, with a
// schedule and Claude alone, so that ChatGPT and Gemini can be added. Each
// test puts back what it saved with `putBack`, so that the next starts from
// the same settings.
//
// The app's keys, as `.env` gives them, name the recordings that the playback
// server answers each provider's calls with.

/** Claude's settings, as the template has them. */
export const claude: ProviderValues = {
	switchedOn: true,
	model: 'claude-sonnet-5-5',
	effort: 'medium',
	webSearch: true,
	country: 'GB',
	longestAnswer: 16000
};

/**
 * The API key of each provider, as `.env` gives it to the app: Claude
 * answers, ChatGPT refuses its key, and Gemini is overloaded, which trying
 * again may help.
 */
export const apiKeys = {
	claude: keyPlaying('answer-without-search'),
	chatgpt: keyPlaying('refused-key'),
	gemini: keyPlaying('overloaded')
};

/** The key secret that the app is given, as `.env` gives it, in the tests of the keys entered in Settings. */
export const keySecret = 'a key secret of at least 32 characters, for the tests';

/** Gives the organisation that the set-up page made a schedule and Claude, as the template has them. */
export async function fillProviders({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	const organisationId = await organisationIdIn(db);
	const edits: Edit[] = [
		{ edit: 'schedule', set: { timesAWeek: 2, timeOfDay: '06:00' } },
		{ edit: 'add-provider', provider: 'claude', values: claude }
	];
	const { fingerprint } = await review(db, { organisationId, edits, providers });
	const saved = await save(db, {
		organisationId,
		edits,
		providers,
		madeBy: { by: 'import' },
		at: new Date('2026-12-01T09:00:00Z'),
		fingerprint
	});
	if (!saved.saved) throw new Error(`The template could not be saved: ${saved.because}.`);
}

/**
 * Puts the providers back as the template has them, Claude alone and never
 * tested, and removes the change records that a user made, for the test
 * after one that saved.
 */
export async function putBack(db: Database): Promise<void> {
	const organisationId = await organisationIdIn(db);
	await db.transaction(async (tx) => {
		await tx.delete(providerSetting).where(eq(providerSetting.organisationId, organisationId));
		await tx
			.insert(providerSetting)
			.values({ organisationId, provider: 'claude', ...claude, position: 0 });
		await tx.delete(changeRecord).where(sql`${changeRecord.madeBy}->>'by' = 'user'`);
	});
}

/** The settings of each provider the organisation holds, by the settings' name for it. */
export async function heldProviders(db: Database) {
	const rows = await db
		.select()
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, await organisationIdIn(db)));
	return Object.fromEntries(rows.map((row) => [row.provider, row]));
}

/** The id of the one organisation. */
async function organisationIdIn(db: Pick<TestDatabase, 'db'>['db']): Promise<string> {
	const [found] = await db.select({ id: organisation.id }).from(organisation);
	return found.id;
}

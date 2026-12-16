// The settings module: the one place that reviews and saves changes to an
// organisation's settings, for Settings and the import alike, so that they
// can never apply different rules. A change is a list of edits (`edits.ts`),
// each to an item by its id with only the fields it changes. `review` says
// what saving them would do against the settings as they are now, and `save`
// writes them in one transaction, under the import's locks, with their
// change records and one recalculation of the hits however many call for it,
// and notes the days whose hits or daily counts it may change, for the
// revisions.
import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { lastFour } from '#lib/api-keys.ts';
import { callsAMonth, type CallsAMonthParts } from '#lib/calls-a-month.ts';
import type { ChangeData, MadeBy } from '#lib/change-records.ts';
import { recordChanges } from '#lib/server/change-records.ts';
import type { Executor } from '#lib/server/db/index.ts';
import { organisation, providerSetting } from '#lib/server/db/schema.ts';
import {
	answersWithHits,
	countAnswers,
	recalculateHits,
	type AnswersWithHits
} from '#lib/server/hits.ts';
import { noteDaysBetween } from '#lib/server/noted-days.ts';
import {
	keyInEnv,
	openKey,
	storeKeys,
	storedColumns,
	storedKeyOf,
	type KeySource
} from '../keys.ts';
import { keyVariable, type Provider } from '../providers.ts';
import { affectsHits, changesBetween, type Unrecorded } from './changes.ts';
import { checkSettings } from './checks.ts';
import {
	applyEdits,
	keysIn,
	type Edit,
	type HeldSettings,
	type NotMade,
	type SettingsError
} from '#lib/settings/edits.ts';
import { readHeldSettings, writeHeldSettings } from './held.ts';
import { storeTested, type Tested } from './provider-status.ts';
import type { ProviderSettings } from './settings.ts';

export interface ReviewRequest {
	organisationId: string;
	edits: Edit[];
	/** The providers the tool can ask, by name, whose adapters check their settings. */
	providers: Record<string, Provider>;
	/**
	 * Where the API keys come from beside the database, for the keys that the
	 * edits enter, which the key secret seals, and which are refused for a
	 * provider whose key `.env` gives. With none, no key secret is set.
	 */
	keys?: KeySource;
}

/** What saving the edits would do, against the settings as they are now. */
export interface Review {
	/** The change records it would make, as data, by kind and then by name. */
	records: ChangeData[];
	/** What it would change that makes no change record. */
	unrecorded: Unrecorded[];
	/** The edits that can no longer be made, which it would leave out. */
	notMade: NotMade[];
	/** Whether it would work out the hits again, and of how many answers; null if not. */
	recalculation: { answers: number } | null;
	/**
	 * The providers switched on after it whose settings or API key it changes,
	 * which get a test call first, in Settings: each with its settings after
	 * it, which the test call is made with.
	 */
	testCalls: ProviderSettings[];
	callsAMonth: { before: CallsAMonth; after: CallsAMonth };
	/** The rules the edits break, at their items and fields. Saving refuses while there are any. */
	errors: SettingsError[];
	/** Of the changes, recorded and unrecorded, so that a save can tell whether they are still those reviewed. */
	fingerprint: string;
}

/** The calls a month that a set of settings gives, with what they are worked out from. */
export interface CallsAMonth extends CallsAMonthParts {
	calls: number;
}

export interface SaveRequest extends ReviewRequest {
	/** Who makes the changes, which their change records keep. */
	madeBy: MadeBy;
	/** When, which their change records keep. */
	at: Date;
	/** The fingerprint of the review that was confirmed. */
	fingerprint: string;
	/** The providers that their test calls have just tested, which it stores as tested at its time. */
	tested?: Tested[];
}

/**
 * What a save did: the review of what it saved, and the hits worked out
 * again, if they were; or why it saved nothing, with the review as it is now.
 */
export type Saved =
	| { saved: true; review: Review; hits: HitsWorkedOutAgain | null }
	| { saved: false; because: 'errors' | 'changed'; review: Review };

/** The answers with a hit of each tracked brand, before and after the hits were worked out again. */
export interface HitsWorkedOutAgain {
	answers: number;
	/** The own brand first, and the others in the order of the settings. */
	trackedBrands: {
		id: string;
		name: string;
		own: boolean;
		/** Null for a brand new in the save. */
		before: AnswersWithHits | null;
		after: AnswersWithHits;
	}[];
}

/** What saving the edits would do, against the organisation's settings as they are now. */
export async function review(db: Executor, request: ReviewRequest): Promise<Review> {
	const before = await readHeldSettings(db, request.organisationId);
	return (await reviewOf(db, before, request)).review;
}

/**
 * Saves the edits in one transaction, under the locks the import takes, so
 * that two saves never interleave. The edits are reviewed again against the
 * settings as they are then, and nothing is saved if there are errors, or if
 * the changes are no longer those of the review confirmed, as its fingerprint
 * says. The edits that can no longer be made are left out. Inside a
 * transaction of the caller's, such as the import's, it saves in a savepoint.
 */
export async function save(db: Executor, request: SaveRequest): Promise<Saved> {
	const { organisationId, madeBy, at, fingerprint, tested = [] } = request;
	return db.transaction(async (tx) => {
		// The mode lets the rows that refer to the organisation be written
		// meanwhile, so that a run can start and a call store its answer, while
		// the worker's analysis of its answers waits, as another save does.
		await tx.execute(sql`lock table ${organisation} in share row exclusive mode`);
		await tx
			.select({ id: organisation.id })
			.from(organisation)
			.where(eq(organisation.id, organisationId))
			.for('no key update');
		const before = await readHeldSettings(tx, organisationId);
		const { review, after } = await reviewOf(tx, before, request);
		if (review.errors.length > 0) return { saved: false, because: 'errors', review };
		if (review.fingerprint !== fingerprint) return { saved: false, because: 'changed', review };

		// The answers with a hit are counted before the settings are written, to
		// set beside those after.
		const hitsBefore = review.recalculation ? await answersWithHits(tx, organisationId) : null;
		await writeHeldSettings(tx, before, after);
		const keys = keysIn(request.edits);
		// A key entered with no secret is an error, so there is one here.
		if (request.keys?.secret) await storeKeys(tx, organisationId, at, keys, request.keys.secret);
		await storeTested(tx, organisationId, at, tested);
		await recordChanges(tx, { organisationId, recordedAt: at, madeBy }, review.records);
		// The days whose answers count now and didn't, or the other way round,
		// for the revisions. The hits worked out again note the days of their own.
		await noteDaysBetween(
			tx,
			organisationId,
			before.organisation.measurementStart,
			after.organisation.measurementStart
		);
		const hits = hitsBefore && (await workOutHitsAgain(tx, before, after, hitsBefore));
		return { saved: true, review, hits };
	});
}

/**
 * Whether the edits are saved, as Settings asks after a save whose answer
 * was lost: whether their review against the settings as they are now finds
 * none of their changes left to make, or else the review. An item that they
 * add and that is there, and one that they remove or archive and that is
 * gone, is no change left; a key entered is one, unless it is the key stored.
 */
export async function wereSaved(
	db: Executor,
	request: ReviewRequest
): Promise<{ saved: true } | { saved: false; review: Review }> {
	const found = await review(db, request);
	const stored = await keysStored(db, request);
	const left =
		found.records.length > 0 ||
		found.unrecorded.some((u) => u.change !== 'api-key' || !stored.has(u.provider));
	return left ? { saved: false, review: found } : { saved: true };
}

/** The providers whose key that the edits enter is the one stored, as the key secret opens it. */
async function keysStored(
	db: Executor,
	{ organisationId, edits, keys: source = noKeySource }: ReviewRequest
): Promise<Set<string>> {
	const entered = keysIn(edits);
	if (Object.keys(entered).length === 0) return new Set();
	const rows = await db
		.select({ provider: providerSetting.provider, ...storedColumns })
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, organisationId));
	return new Set(
		rows
			.filter(({ provider, ...columns }) => {
				const key = storedKeyOf(columns);
				return (
					provider in entered &&
					key !== null &&
					openKey(source.secret, provider, key.sealed) === entered[provider]
				);
			})
			.map(({ provider }) => provider)
	);
}

/** The review of the edits against the settings before them, with the settings after. */
async function reviewOf(
	db: Executor,
	before: HeldSettings,
	{ organisationId, edits, providers, keys: source = noKeySource }: ReviewRequest
): Promise<{ review: Review; after: HeldSettings }> {
	const applied = applyEdits(before, edits, Object.keys(providers));
	const { after } = applied;
	const { records, unrecorded } = changesBetween(before, after);
	const keys = keysEntered(edits, after);
	const errors = [
		...applied.errors,
		...keyErrors(keys, source),
		...checkSettings(before, after, providers)
	];
	for (const [provider, key] of Object.entries(keys)) {
		if (key !== '') unrecorded.push({ change: 'api-key', provider, lastFour: lastFour(key) });
	}

	// Settings made from nothing have no hits to work out again, unless answers
	// were asked for by hand meanwhile.
	let recalculation: Review['recalculation'] = null;
	if (records.some(affectsHits)) {
		const answers = await countAnswers(db, organisationId);
		if (answers > 0 || before.schedule !== null) recalculation = { answers };
	}

	const testCalls = after.providers.filter((p) => {
		const b = before.providers.find((x) => x.provider === p.provider);
		return p.switchedOn && (JSON.stringify(b) !== JSON.stringify(p) || p.provider in keys);
	});

	return {
		review: {
			records,
			unrecorded,
			notMade: applied.notMade,
			recalculation,
			testCalls,
			callsAMonth: { before: callsAMonthOf(before), after: callsAMonthOf(after) },
			errors,
			fingerprint: createHash('sha256')
				.update(JSON.stringify({ records, unrecorded }))
				.digest('hex')
		},
		after
	};
}

/** With no key secret, and no key in `.env`. */
const noKeySource: KeySource = { env: {}, secret: undefined };

/** The API keys that the edits enter for the providers there are after them. */
function keysEntered(edits: Edit[], after: HeldSettings): Record<string, string> {
	return Object.fromEntries(
		Object.entries(keysIn(edits)).filter(([provider]) =>
			after.providers.some((p) => p.provider === provider)
		)
	);
}

/**
 * The keys entered that can't be stored: one for a provider whose key `.env`
 * gives, which wins, and any with no key secret to seal it with.
 */
function keyErrors(keys: Record<string, string>, source: KeySource): SettingsError[] {
	return Object.keys(keys).flatMap((provider): SettingsError[] => {
		const at = { item: 'provider', provider } as const;
		if (keyInEnv(source, provider)) {
			const variable = keyVariable(provider);
			return [{ at, field: 'apiKey', problem: { problem: 'key-in-env', variable } }];
		}
		if (!source.secret) return [{ at, field: 'apiKey', problem: { problem: 'no-key-secret' } }];
		return [];
	});
}

function callsAMonthOf(settings: HeldSettings): CallsAMonth {
	const parts = {
		activeQuestions: settings.questions.filter((q) => q.status === 'active').length,
		providersSwitchedOn: settings.providers.filter((p) => p.switchedOn).length,
		timesAWeek: settings.schedule?.timesAWeek ?? 0
	};
	return { ...parts, calls: callsAMonth(parts) };
}

/**
 * Works out the hits of every answer of the organisation again, once its
 * settings are written, and gives how many answers held a mention and a
 * citation of each tracked brand, before and after.
 */
async function workOutHitsAgain(
	tx: Executor,
	before: HeldSettings,
	after: HeldSettings,
	hitsBefore: Map<string, AnswersWithHits>
): Promise<HitsWorkedOutAgain> {
	const organisationId = after.organisation.id;
	const answers = await recalculateHits(tx, organisationId);
	const hitsAfter = await answersWithHits(tx, organisationId);
	const none = { mentioning: 0, citing: 0 };
	const brands = [
		...after.trackedBrands.filter((brand) => brand.own),
		...after.trackedBrands.filter((brand) => !brand.own)
	];
	return {
		answers,
		trackedBrands: brands.map(({ id, name, own }) => ({
			id,
			name,
			own,
			before: before.trackedBrands.some((brand) => brand.id === id)
				? (hitsBefore.get(id) ?? none)
				: null,
			after: hitsAfter.get(id) ?? none
		}))
	};
}

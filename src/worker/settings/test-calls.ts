// The test calls that a save in Settings makes first, outside its
// transaction, so that no lock is held while a provider answers: to each
// provider switched on whose settings or key it changes, the short call that
// `check` makes, with the settings and key of the draft, or the key looked up
// as a call looks it up. Nothing is saved if any fails. The answer is neither
// stored nor taken as the model the provider reports.
import type { ToolFailure } from '#lib/call-failures.ts';
import type { Executor } from '#lib/server/db/index.ts';
import { keysIn } from '#lib/settings/edits.ts';
import { lookUpKey, type CallKey, type KeySource } from '../keys.ts';
import { ownFailure, type Provider } from '../providers.ts';
import type { Tested } from './provider-status.ts';
import { review, save, type Review, type Saved, type SaveRequest } from './review-and-save.ts';
import type { ProviderSettings } from './settings.ts';

/** How long a test call may take before it is given up, two minutes, so that a save never hangs. */
export const testCallTimeLimit = 2 * 60 * 1000;

/** A test call to make: to the provider of the settings, with them, and with the key. */
export interface TestCall {
	settings: ProviderSettings;
	/**
	 * The API key to call with: the draft's, or the one looked up as a call
	 * looks it up, or the failure of a stored key that can't be read.
	 */
	key: CallKey;
}

/** What a test call gave. */
export type TestCalled =
	| { provider: string; ok: true; modelThatAnswered: string }
	| {
			provider: string;
			ok: false;
			/** The provider's error, in its own words, or the tool's own failure, in English. */
			error: string;
			/** The tool's own failure, as data that Settings words, where the provider gave none. */
			own?: ToolFailure;
			/** Whether trying again may help. */
			retryable: boolean;
	  };

/** A test call that failed. */
export type FailedTestCall = Extract<TestCalled, { ok: false }>;

/**
 * What a save in Settings did: what the settings module's save did, or,
 * where a test call failed first, that nothing was saved, with the review
 * that was confirmed and the test calls that failed.
 */
export type SavedAfterTestCalls =
	Saved | { saved: false; because: 'test-calls'; review: Review; failed: FailedTestCall[] };

/**
 * Saves the edits as a save in Settings does, as the review whose fingerprint
 * is given confirmed: where the changes are no longer those reviewed, since
 * the settings have changed meanwhile, nothing is saved, and the review as it
 * is now is given. Each provider switched on whose settings or key change
 * gets a test call first, with the key in the edits, or else the key looked
 * up as a call looks it up, and where any fails, nothing is saved, and the
 * failures are given. Edits that break a rule are saved by no one, so they
 * are tested by no one.
 */
export async function saveWithTestCalls(
	db: Executor,
	request: Omit<SaveRequest, 'tested'> & { keys: KeySource },
	{ timeLimit = testCallTimeLimit } = {}
): Promise<SavedAfterTestCalls> {
	// The review before the transaction, which names the providers whose
	// test calls come first, outside it.
	const now = await review(db, request);
	if (now.fingerprint !== request.fingerprint)
		return { saved: false, because: 'changed', review: now };
	const tested: Tested[] = [];
	if (now.errors.length === 0) {
		const { organisationId, edits, providers, keys } = request;
		const entered = keysIn(edits);
		const keyOf = async (provider: string): Promise<CallKey> =>
			provider in entered
				? { ok: true, apiKey: entered[provider] }
				: lookUpKey(db, organisationId, provider, keys);
		const calls = await Promise.all(
			now.testCalls.map(async (settings) => ({ settings, key: await keyOf(settings.provider) }))
		);
		const called = await makeTestCalls(providers, calls, { timeLimit });
		const failed = called.filter((c) => !c.ok);
		if (failed.length > 0) return { saved: false, because: 'test-calls', review: now, failed };
		for (const c of called) if (c.ok) tested.push(c);
	}
	return save(db, { ...request, tested });
}

/**
 * Makes the test calls, all at once, each given up after the time limit,
 * and gives what each gave, in the order given.
 */
export function makeTestCalls(
	providers: Record<string, Provider>,
	calls: TestCall[],
	{ timeLimit = testCallTimeLimit } = {}
): Promise<TestCalled[]> {
	return Promise.all(
		calls.map(({ settings, key }) =>
			testCall(providers[settings.provider], settings, key, timeLimit)
		)
	);
}

async function testCall(
	provider: Provider,
	settings: ProviderSettings,
	key: CallKey,
	timeLimit: number
): Promise<TestCalled> {
	const { provider: name } = settings;
	// A stored key that can't be read: the provider is not asked.
	if (!key.ok) return failed(name, key.failure);
	const aborting = new AbortController();
	let timer: NodeJS.Timeout | undefined;
	// The call is aborted at the time limit, and given up then even if it
	// keeps going.
	const givenUp = new Promise<'given up'>((resolve) => {
		timer = setTimeout(() => {
			aborting.abort();
			resolve('given up');
		}, timeLimit);
	});
	const checked = provider.check(settings, { signal: aborting.signal, apiKey: key.apiKey });
	const outcome = await Promise.race([checked.then((c) => c.outcome), givenUp]);
	clearTimeout(timer);

	if (outcome === 'given up') {
		return failed(name, ownFailure({ failure: 'no-answer' }, { retryable: true }));
	}
	if (outcome.ok) {
		return { provider: name, ok: true, modelThatAnswered: outcome.answer.modelThatAnswered };
	}
	return failed(name, outcome.failure);
}

/** A test call that failed, with the failure's words and data, and whether trying again may help, but not what it used. */
function failed(
	provider: string,
	{ error, own, retryable }: { error: string; own?: ToolFailure; retryable: boolean }
): FailedTestCall {
	return { provider, ok: false, error, ...(own ? { own } : {}), retryable };
}

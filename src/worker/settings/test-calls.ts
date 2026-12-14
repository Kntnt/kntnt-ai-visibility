// The test calls that a save in Settings makes first, outside its
// transaction, so that no lock is held while a provider answers: to each
// provider switched on whose settings it changes, the short call that `check`
// makes, with the settings and key of the draft, or the key looked up as a
// call looks it up. Nothing is saved if any
// fails. The answer is neither stored nor taken as the model the provider
// reports.
import type { CallKey } from '../keys.ts';
import type { Failure, Provider } from '../providers.ts';
import type { Review, Saved } from './review-and-save.ts';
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
			/** The provider's error, in its own words, or null where no answer came within the time limit. */
			error: string | null;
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
	// A stored key that can't be read: the provider is not asked.
	if (!key.ok) return { provider: settings.provider, ok: false, ...errorOf(key.failure) };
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

	const { provider: name } = settings;
	if (outcome === 'given up') return { provider: name, ok: false, error: null, retryable: true };
	if (outcome.ok) {
		return { provider: name, ok: true, modelThatAnswered: outcome.answer.modelThatAnswered };
	}
	return { provider: name, ok: false, ...errorOf(outcome.failure) };
}

/** A failure's error, and whether trying again may help. */
function errorOf({ error, retryable }: Failure): { error: string; retryable: boolean } {
	return { error, retryable };
}

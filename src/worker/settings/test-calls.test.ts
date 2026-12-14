import { describe, expect, it } from 'vitest';
import { answer, failure, FakeProvider, stuck } from '#test/fake-provider.ts';
import type { AskOptions } from '../providers.ts';
import type { ProviderSettings } from './settings.ts';
import { makeTestCalls } from './test-calls.ts';

// The test calls that a save in Settings makes first, to the providers
// switched on whose settings it changes: the call `check` makes, with the
// settings and key given, each limited in time.

/** The question a fake provider's check asks. */
const checkQuestion = 'What is the capital of the United Kingdom?';

const settings = (provider: string, values: Partial<ProviderSettings> = {}): ProviderSettings => ({
	provider,
	switchedOn: true,
	model: `${provider}-model`,
	effort: 'medium',
	webSearch: true,
	country: 'GB',
	longestAnswer: 16000,
	...values
});

/** No key given: the provider's adapter fails the call. */
const none = { ok: true, apiKey: undefined } as const;

describe('the test calls', () => {
	it('ask each provider with its settings and key, and give the model that answered', async () => {
		const claude = new FakeProvider();
		claude.gives(checkQuestion, answer({ modelThatAnswered: 'claude-model-20270101' }));
		const tested = settings('claude', { effort: 'high' });

		const called = await makeTestCalls({ claude }, [
			{ settings: tested, key: { ok: true, apiKey: 'a-key' } }
		]);

		expect(called).toEqual([
			{ provider: 'claude', ok: true, modelThatAnswered: 'claude-model-20270101' }
		]);
		expect(claude.asked).toEqual([{ question: checkQuestion, settings: tested, apiKey: 'a-key' }]);
	});

	it('give a provider’s error, and whether trying again may help', async () => {
		const claude = new FakeProvider();
		const chatgpt = new FakeProvider();
		claude.gives(checkQuestion, failure('HTTP 401: invalid x-api-key'));
		chatgpt.gives(checkQuestion, failure('HTTP 529: Overloaded', { retryable: true }));

		const called = await makeTestCalls({ claude, chatgpt }, [
			{ settings: settings('claude'), key: none },
			{ settings: settings('chatgpt'), key: none }
		]);

		expect(called).toEqual([
			{ provider: 'claude', ok: false, error: 'HTTP 401: invalid x-api-key', retryable: false },
			{ provider: 'chatgpt', ok: false, error: 'HTTP 529: Overloaded', retryable: true }
		]);
	});

	it('fail a provider whose stored key can’t be read, without asking it, as trying again will not help', async () => {
		const claude = new FakeProvider();
		const error = 'The API key saved in Settings can’t be read.';
		const own = { failure: 'unreadable-key' } as const;

		const called = await makeTestCalls({ claude }, [
			{
				settings: settings('claude'),
				key: { ok: false, failure: { error, own, retryable: false } }
			}
		]);

		expect(called).toEqual([{ provider: 'claude', ok: false, error, own, retryable: false }]);
		expect(claude.asked).toEqual([]);
	});

	it('are made at once', async () => {
		// Claude answers only once ChatGPT has been asked, which it never is
		// while Claude's call waits for its answer, unless the two are made at once.
		const claude = new FakeProvider();
		claude.gives(checkQuestion, stuck());
		const chatgpt = new (class extends FakeProvider {
			check(settings: ProviderSettings, options: AskOptions) {
				claude.release();
				return super.check(settings, options);
			}
		})();

		const called = await makeTestCalls(
			{ claude, chatgpt },
			[
				{ settings: settings('claude'), key: none },
				{ settings: settings('chatgpt'), key: none }
			],
			{ timeLimit: 2_000 }
		);

		expect(called.map((c) => c.ok)).toEqual([true, true]);
	});

	it('give up on a provider that hasn’t answered within the time limit, as a failure of the tool’s own that trying again may help', async () => {
		const claude = new FakeProvider();
		const chatgpt = new FakeProvider();
		claude.gives(checkQuestion, stuck());

		const called = await makeTestCalls(
			{ claude, chatgpt },
			[
				{ settings: settings('claude'), key: none },
				{ settings: settings('chatgpt'), key: none }
			],
			{ timeLimit: 50 }
		);

		expect(called).toEqual([
			{
				provider: 'claude',
				ok: false,
				error: 'No answer came within two minutes.',
				own: { failure: 'no-answer' },
				retryable: true
			},
			{ provider: 'chatgpt', ok: true, modelThatAnswered: 'chatgpt-model' }
		]);
		claude.release();
	});
});

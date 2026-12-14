import { describe, expect, it } from 'vitest';
import { playback, recording } from '#test/playback.ts';
import { providersFrom } from './providers.ts';
import type { Fetch } from './providers/http.ts';

// The providers as an environment sets them up: each with its API key, and,
// in the browser tests alone, an API address in place of its provider's own.

const signal = new AbortController().signal;

/** The provider's own API address, and the path of its request for an answer. */
const addresses = {
	claude: { own: 'https://api.anthropic.com/v1', path: '/messages' },
	chatgpt: { own: 'https://api.openai.com/v1', path: '/responses' },
	gemini: {
		own: 'https://generativelanguage.googleapis.com/v1beta',
		path: '/models/gemini-3.8-flash:generateContent'
	}
};

describe.each(Object.entries(addresses))(
	'%s, as the environment sets it up,',
	(name, { own, path }) => {
		/** The address that the provider's check sends its request to, in the environment. */
		async function requestedIn(env: Record<string, string>): Promise<string> {
			const { settings, exchanges } = await recording(`${name}/answer-without-search`);
			const fetch = playback(exchanges);
			const { outcome } = await providersFrom(env, fetch)[name].check(settings, { signal });
			expect(outcome.ok).toBe(true);
			return fetch.requests[0].url;
		}

		const key = `AI_VISIBILITY_${name.toUpperCase()}_API_KEY`;

		it('asks its provider at the provider’s own address', async () => {
			expect(await requestedIn({ [key]: 'test-key' })).toBe(`${own}${path}`);
		});

		it('asks at the address the environment gives in place of it', async () => {
			const address = `http://127.0.0.1:9/${name}`;
			const env = {
				[key]: 'test-key',
				[`AI_VISIBILITY_${name.toUpperCase()}_API_ADDRESS`]: address
			};

			expect(await requestedIn(env)).toBe(`${address}${path}`);
		});

		it('asks with the key a call gives, in place of the environment’s, and leaves it out of the exchanges', async () => {
			const { settings, exchanges } = await recording(`${name}/answer-without-search`);
			const sent: string[] = [];
			const played = playback(exchanges);
			const fetch: Fetch = (input, init) => {
				sent.push(JSON.stringify(Object.fromEntries(new Headers(init?.headers))));
				return played(input, init);
			};
			const provider = providersFrom({ [key]: 'key-in-env' }, fetch)[name];

			const checked = await provider.check(settings, { signal, apiKey: 'key-given' });

			expect(checked.outcome.ok).toBe(true);
			expect(sent[0]).toContain('key-given');
			expect(sent[0]).not.toContain('key-in-env');
			expect(JSON.stringify(checked.exchanges)).not.toContain('key-given');
		});

		it('has no key where the environment gives none', async () => {
			const { settings } = await recording(`${name}/answer-without-search`);
			const { outcome } = await providersFrom({}, playback([]))[name].check(settings, { signal });

			expect(outcome).toEqual({
				ok: false,
				failure: {
					error: `No API key is set: enter one in Settings, or set the environment variable ${key}.`,
					own: { failure: 'no-key', variable: key },
					retryable: false
				}
			});
		});
	}
);

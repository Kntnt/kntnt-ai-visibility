import { describe, expect, it } from 'vitest';
import { playback, recording } from '#test/playback.ts';
import { providersFrom } from './providers.ts';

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

		it('has no key where the environment gives none', async () => {
			const { settings } = await recording(`${name}/answer-without-search`);
			const { outcome } = await providersFrom({}, playback([]))[name].check(settings, { signal });

			expect(outcome).toEqual({
				ok: false,
				failure: {
					error: `The environment variable ${key}, with the API key, is not set.`,
					retryable: false
				}
			});
		});
	}
);

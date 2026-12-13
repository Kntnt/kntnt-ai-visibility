import { readFile } from 'node:fs/promises';
import type { Exchange, Recording } from '../src/worker/providers.ts';
import { urlOf, type Fetch } from '../src/worker/providers/http.ts';

/**
 * Reads a recording of a provider's HTTP responses from `test/recordings/`,
 * such as `claude/answer-with-search`. Most were saved by `check --save`
 * from real calls; the few that could not be provoked were built by hand,
 * and say so in `built`.
 */
export async function recording(name: string): Promise<Recording> {
	const file = new URL(`recordings/${name}.json`, import.meta.url);
	return JSON.parse(await readFile(file, 'utf8')) as Recording;
}

/** A fetch that keeps the requests it was sent, so that a test can see what an adapter asked. */
export type PlaybackFetch = Fetch & { requests: Exchange['request'][] };

/**
 * A fetch that responds to each request with the next recorded response, in
 * order, and never reaches the network. A request beyond the recording fails
 * the test.
 */
export function playback(exchanges: Exchange[]): PlaybackFetch {
	const requests: Exchange['request'][] = [];
	const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
		requests.push({
			method: init?.method ?? 'GET',
			url: urlOf(input),
			body: typeof init?.body === 'string' ? JSON.parse(init.body) : null
		});
		if (init?.signal?.aborted) return Promise.reject(init.signal.reason as Error);
		const next = exchanges[requests.length - 1];
		if (!next) {
			return Promise.reject(
				new Error(`The recording has no response for request ${requests.length}.`)
			);
		}
		const { status, headers, body } = next.response;
		const text = typeof body === 'string' ? body : JSON.stringify(body);
		return Promise.resolve(new Response(text, { status, headers }));
	};
	return Object.assign(fetch, { requests });
}

/** A fetch whose response never comes: it waits until the request is aborted, as by a timeout. */
export const hanging: Fetch = (_input, init) =>
	new Promise((_resolve, reject) => {
		const signal = init?.signal;
		if (signal?.aborted) reject(signal.reason as Error);
		signal?.addEventListener('abort', () => reject(signal.reason as Error), { once: true });
	});

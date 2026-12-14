import { readFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { Recording } from '../../src/worker/providers.ts';

/**
 * The API key that makes the playback server answer with a recording of the
 * provider's, such as `refused-key`. The key is not the recording's bare
 * name, since an adapter leaves its key out of every error, and a name such
 * as `overloaded` is a word of the provider's error.
 */
export function keyPlaying(recording: string): string {
	return `playback:${recording}`;
}

/** The playback server, running. */
export interface PlaybackServer {
	/** Its address, such as `http://127.0.0.1:52817`. */
	url: string;
	stop(): Promise<void>;
}

/**
 * Starts a server that stands in for the providers' APIs in the browser
 * tests, so that no test reaches a provider. Each provider's adapter in the
 * app is given `<url>/<provider>`, such as `<url>/claude`, as its API address,
 * and the server answers each request with the recording in
 * `test/recordings/<provider>/` that the API key sent names, as `keyPlaying`
 * makes it, such as `playback:refused-key`. A recording of several responses
 * gives them in turn.
 *
 * A recording whose answer leads the adapter on to an address of the
 * provider's, as Gemini's redirects do, is refused, since the adapter would
 * follow it there.
 */
export async function startPlaybackServer(): Promise<PlaybackServer> {
	/** How many responses of each recording have been given. */
	const given = new Map<string, number>();
	const server = createServer((request, response) => {
		// The request is read to its end, though its body says nothing that is played back.
		request.resume();
		request.on('end', () => {
			const path = new URL(request.url ?? '/', 'http://playback').pathname;
			const provider = path.split('/')[1] ?? '';
			const key = keyIn(request.headers, request.url ?? '');
			void answer(response, provider, key?.match(/^playback:(.*)$/)?.[1], given);
		});
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const { port } = server.address() as AddressInfo;
	return {
		url: `http://127.0.0.1:${port}`,
		async stop() {
			server.closeAllConnections();
			server.close();
			await once(server, 'close');
		}
	};
}

/** Answers with the next response of the provider's recording of the name. */
async function answer(
	response: ServerResponse,
	provider: string,
	recorded: string | undefined,
	given: Map<string, number>
): Promise<void> {
	const name = `${provider}/${recorded}`;
	const recording =
		/^[a-z]+$/.test(provider) && recorded && /^[a-z-]+$/.test(recorded) && (await read(name));
	if (!recording) {
		return refuse(response, `The playback server has no recording ${name} in test/recordings.`);
	}
	if (JSON.stringify(recording.exchanges).includes('grounding-api-redirect')) {
		return refuse(
			response,
			`The recording ${name} leads on to the provider, so it is not played back.`
		);
	}
	const count = given.get(name) ?? 0;
	given.set(name, count + 1);
	const { status, headers, body } =
		recording.exchanges[count % recording.exchanges.length].response;
	response.writeHead(status, headers);
	response.end(typeof body === 'string' ? body : JSON.stringify(body));
}

/** The recording, or undefined where there is none of that name. */
async function read(name: string): Promise<Recording | undefined> {
	const file = new URL(`../recordings/${name}.json`, import.meta.url);
	try {
		return JSON.parse(await readFile(file, 'utf8')) as Recording;
	} catch {
		return undefined;
	}
}

/** A failure that the test shows, as the provider's error, where it went wrong. */
function refuse(response: ServerResponse, message: string): void {
	response.writeHead(500, { 'content-type': 'application/json' });
	response.end(JSON.stringify({ error: { message } }));
}

/** The API key a request sends, as each provider's API takes it. */
function keyIn(headers: IncomingHttpHeaders, url: string): string | undefined {
	const bearer = headers.authorization?.match(/^Bearer (.+)$/)?.[1];
	const given = headers['x-api-key'] ?? headers['x-goog-api-key'] ?? bearer;
	return (
		(Array.isArray(given) ? given[0] : given) ??
		new URL(url, 'http://playback').searchParams.get('key') ??
		undefined
	);
}

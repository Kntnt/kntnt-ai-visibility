import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Webhook } from 'standardwebhooks';

/** A request that the fake receiver took, as it came. */
export interface Received {
	/** The path, with any query, that it was sent to, such as `/deliveries`. */
	path: string;
	method: string;
	headers: IncomingHttpHeaders;
	/** The body, as sent. */
	body: string;
	/** Its place among the requests that every fake receiver of the test's process has taken, from 1, which orders them across receivers. */
	place: number;
}

/**
 * How the fake receiver answers: with a status, such as 204, a receiver's
 * error or a redirect, to the `location` given, and a body of its own; by
 * hanging up without a status, as a network error; or not at all, so that the
 * sender gives up.
 */
export type ReceiverAnswer =
	{ status: number; location?: string; body?: string } | 'hang up' | 'no answer';

/** The fake receiver, running. */
export interface Receiver {
	/** Its address, such as `http://127.0.0.1:52817`, which a destination's address starts with. */
	url: string;
	/** What it has taken, oldest first. */
	received: Received[];
	/** Makes it answer what comes from now on so; until told otherwise, it answers 204. */
	answerWith(answer: ReceiverAnswer): void;
	/**
	 * The deliveries it has taken, oldest first, each checked against the
	 * destination's secret with the standardwebhooks package, as a receiver
	 * checks one, and parsed: their ids, as `webhook-id` gives them, and their
	 * bodies. Throws where a delivery's signature doesn't hold, or is missing.
	 */
	deliveries(secret: string): { id: string; body: unknown }[];
	stop(): Promise<void>;
}

/**
 * Starts a receiver that stands in for a receiver at a destination in the
 * tests, so that no delivery reaches the internet: an HTTP server on the
 * machine's own loopback address, which the tests' apps and workers may reach,
 * since they allow private destinations. It takes every request, and answers
 * as the test asks with `answerWith()`.
 */
/** How many requests the fake receivers of the test's process have taken. */
let taken = 0;

export async function startReceiver(): Promise<Receiver> {
	const received: Received[] = [];
	let answer: ReceiverAnswer = { status: 204 };
	const server = createServer((request, response) => {
		const chunks: Buffer[] = [];
		request.on('data', (chunk: Buffer) => chunks.push(chunk));
		request.on('end', () => {
			received.push({
				path: request.url ?? '/',
				method: request.method ?? '',
				headers: request.headers,
				body: Buffer.concat(chunks).toString('utf8'),
				place: ++taken
			});
			if (answer === 'no answer') return;
			if (answer === 'hang up') return request.socket.destroy();
			const { status, location, body } = answer;
			response.writeHead(status, location ? { location } : {});
			response.end(body);
		});
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const { port } = server.address() as AddressInfo;

	return {
		url: `http://127.0.0.1:${port}`,
		received,
		answerWith(given) {
			answer = given;
		},
		deliveries(secret) {
			const webhook = new Webhook(secret);
			return received.map(({ headers, body }) => ({
				id: String(headers['webhook-id']),
				body: webhook.verify(body, headers as Record<string, string>)
			}));
		},
		async stop() {
			server.closeAllConnections();
			server.close();
			await once(server, 'close');
		}
	};
}

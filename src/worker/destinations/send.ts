// The one sender of deliveries, through which every delivery goes to its
// destination, the test delivery too. It checks the address again, signs the
// delivery with the destination's secret by the Standard Webhooks
// specification, and POSTs it to the addresses the check found, following no
// redirect. The receiver has taken it when it answers with any 2xx status
// within `deliveryTimeout`, 30 seconds; anything else is a failure. Of the receiver's answer,
// only its status is kept, never what it says, so that nothing that lies
// behind an address reaches the tool.
import { request as httpRequest, type OutgoingHttpHeaders } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import { performance } from 'node:perf_hooks';
import { Webhook } from 'standardwebhooks';
import { deliveryTimeout } from '#lib/destinations.ts';
import { userAgent } from '#lib/server/release.ts';
import {
	checkAddress,
	type AddressProblem,
	type Resolve,
	type ResolvedAddress
} from './address.ts';

/** A destination, as a delivery is sent to it: its address, and its secret, which signs the delivery. */
export interface Destination {
	/** The address, as saved, or as entered where a test delivery is sent before saving. */
	address: string;
	/** The secret, opened, or undefined where it can't be read, as after the key secret changed. */
	secret: string | undefined;
}

/**
 * A delivery: its id, which stays the same each time it is sent, and its
 * body, as the JSON text that is sent, which is the same each time too.
 */
export interface Delivery {
	id: string;
	body: string;
}

/**
 * Why a delivery failed: the destination's secret can't be read; its address
 * no longer passes the check; the receiver answered with a status that isn't
 * 2xx, a redirect among them; it didn't answer in time; or the network's
 * error, such as `ECONNREFUSED`, which comes before any answer.
 */
export type DeliveryFailure =
	| { failure: 'secret' }
	| { failure: 'address'; problem: AddressProblem }
	| { failure: 'status'; status: number }
	| { failure: 'timeout' }
	| { failure: 'network'; error: string };

/**
 * What sending a delivery came to, and how long it took, in milliseconds:
 * delivered, with the receiver's status, or failed, and why.
 */
export type SendOutcome =
	| { delivered: true; status: number; took: number }
	| { delivered: false; failure: DeliveryFailure; took: number };

/** How a delivery is sent: whether private destinations are allowed, as `.env` says, and how long the receiver has. */
export interface SendOptions {
	allowPrivate: boolean;
	/** How a host is resolved; by default by the system's DNS. */
	resolve?: Resolve;
	/** In milliseconds; by default `deliveryTimeout`. */
	timeout?: number;
}

/**
 * Sends a delivery to a destination, once, and gives what it came to. It
 * never throws for what the receiver or the network does. The signature's
 * timestamp is when it is sent, by the system's clock, as the receiver
 * checks it against its own.
 */
export async function send(
	{ address, secret }: Destination,
	{ id, body }: Delivery,
	{ allowPrivate, resolve, timeout = deliveryTimeout }: SendOptions
): Promise<SendOutcome> {
	const started = performance.now();
	const failed = (failure: DeliveryFailure): SendOutcome => ({
		delivered: false,
		failure,
		took: performance.now() - started
	});

	const webhook = secret === undefined ? undefined : webhookOf(secret);
	if (!webhook) return failed({ failure: 'secret' });
	const checked = await checkAddress(address, { allowPrivate, resolve });
	if (!checked.passes) return failed({ failure: 'address', problem: checked.problem });

	const sentAt = new Date();
	const headers: OutgoingHttpHeaders = {
		'content-type': 'application/json',
		'user-agent': userAgent,
		'webhook-id': id,
		'webhook-timestamp': String(Math.floor(sentAt.getTime() / 1000)),
		'webhook-signature': webhook.sign(id, sentAt, body)
	};
	try {
		const status = await post(checked.url, checked.addresses, headers, body, timeout);
		const took = performance.now() - started;
		return status >= 200 && status < 300
			? { delivered: true, status, took }
			: { delivered: false, failure: { failure: 'status', status }, took };
	} catch (error) {
		return failed(error instanceof TimedOut ? { failure: 'timeout' } : networkFailure(error));
	}
}

/** The signer of the secret, or none where it isn't one, which a secret the tool made always is. */
function webhookOf(secret: string): Webhook | undefined {
	try {
		return new Webhook(secret);
	} catch {
		return undefined;
	}
}

class TimedOut extends Error {}

/**
 * POSTs the payload to the address, connecting only to the IP addresses that
 * its host was checked to resolve to, and gives the receiver's status once it
 * comes, without reading what it says. Node follows no redirect. Throws
 * `TimedOut` where no status comes in time, or the network's error.
 */
function post(
	url: URL,
	addresses: ResolvedAddress[],
	headers: OutgoingHttpHeaders,
	payload: string,
	timeout: number
): Promise<number> {
	const signal = AbortSignal.timeout(timeout);
	return new Promise((resolve, reject) => {
		const request = (url.protocol === 'https:' ? httpsRequest : httpRequest)(
			url,
			{ method: 'POST', headers, agent: false, lookup: pinnedTo(addresses), signal },
			(response) => {
				resolve(response.statusCode ?? 0);
				response.destroy();
			}
		);
		request.on('error', (error) => reject(signal.aborted ? new TimedOut() : error));
		request.end(payload);
	});
}

/** Resolves any host to the addresses given, as a connection looks it up, with every address or one. */
function pinnedTo(addresses: ResolvedAddress[]): LookupFunction {
	return (_host, options, callback) => {
		if (options.all) callback(null, addresses);
		else callback(null, addresses[0].address, addresses[0].family);
	};
}

/** The network's error, by its code where it has one, such as `ECONNREFUSED`. */
function networkFailure(error: unknown): DeliveryFailure {
	const code = (error as { code?: unknown }).code;
	const text = typeof code === 'string' ? code : error instanceof Error ? error.message : '';
	return { failure: 'network', error: text || 'unknown' };
}

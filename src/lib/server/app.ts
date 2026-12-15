import { redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import type { PgBoss } from 'pg-boss';
import { createAuth, type Auth } from './auth.ts';
import { connect, type Database } from './db/index.ts';
import { requireEnv } from './env.ts';
import { log } from './log.ts';
import { keySourceFrom, type KeySource } from '../../worker/keys.ts';
import { providers } from '../../worker/providers.ts';
import { startBoss } from '../../worker/queue.ts';

// The app's database, Better Auth and job queue are made at the first request
// that needs them, so that building the app, which imports the pages' server
// code, needs neither a database nor a secret. Only the app imports this module.

let db: Database | undefined;
let betterAuth: Auth | undefined;
let boss: Promise<PgBoss> | undefined;
let keys: KeySource | undefined;

/** The app's database. */
export function database(): Database {
	return (db ??= connect(requireEnv('DATABASE_URL')));
}

/**
 * Where the providers' API keys come from beside the database: `.env`, with
 * the key secret that seals the keys entered in Settings. The app reads it
 * as it starts (`init` in `hooks.server.ts`), so that it refuses to start
 * with a key secret too short.
 */
export function keySource(): KeySource {
	return (keys ??= keySourceFrom(process.env));
}

/**
 * Better Auth, on the app's database, letting it set its cookies through
 * SvelteKit's, as the hook and the form actions call it.
 */
export function auth(): Auth {
	return (betterAuth ??= createAuth(database(), [sveltekitCookies(getRequestEvent)]));
}

/**
 * The worker's job queue, kept in the database, which the app only sends to,
 * as the commands do: it puts the calls of a run started in Status there, and
 * the worker makes them (ADR 0001). The app works no queue, plans no runs and
 * leaves looking after the queue to the worker. If it can't be started, as
 * when the database can't be reached, the next request that needs it tries
 * again.
 */
export function queue(): Promise<PgBoss> {
	boss ??= startBoss(requireEnv('DATABASE_URL'), providers, { worker: false, log }).catch(
		(error: unknown) => {
			boss = undefined;
			throw error;
		}
	);
	return boss;
}

/**
 * Calls one of Better Auth's endpoints, such as `/sign-in/email`, through its
 * HTTP handler, with the request's own headers, as if the browser had sent
 * this body to it, and gives the handler's response. Better Auth's rate limiting
 * applies there, keyed by the client's address that the request carries, as
 * it does not to calls to its API made on the server; the cookies that the
 * response sets go to the browser, as the API's would.
 *
 * The handler is never mounted at an address of its own: only the endpoints
 * that the app calls this way can be reached, and none of the organisation
 * plugin's, such as one that creates another organisation.
 */
export async function throughHandler(path: `/${string}`, body: unknown): Promise<Response> {
	const event = getRequestEvent();
	const headers = new Headers(event.request.headers);
	headers.set('content-type', 'application/json');
	headers.delete('content-length');
	const response = await auth().handler(
		new Request(new URL(`/api/auth${path}`, event.url), {
			method: 'POST',
			headers,
			body: JSON.stringify(body)
		})
	);
	const cookies = response.headers.get('set-cookie');
	if (cookies) {
		for (const [name, attributes] of parseSetCookieHeader(cookies)) {
			event.cookies.set(name, attributes.value, {
				...toCookieOptions(attributes),
				path: attributes.path || '/'
			});
		}
	}
	return response;
}

/**
 * Signs in a user who has just chosen their password, on the set-up page or
 * the set-password page, through Better Auth's handler, so that its rate
 * limiting counts it with the other sign-ins from the address, and shows
 * them the Overview. Where too many sign-ins have come from the address, the
 * password is chosen all the same, and sign-in is shown, to sign in with it
 * later.
 */
export async function signInAfterwards(email: string, password: string): Promise<never> {
	const response = await throughHandler('/sign-in/email', { email, password });
	if (response.status === 429) redirect(303, '/sign-in');
	if (!response.ok) throw new Error(`Better Auth responded to a sign-in with ${response.status}.`);
	redirect(303, '/');
}

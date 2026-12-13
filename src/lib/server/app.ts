import { getRequestEvent } from '$app/server';
import { parseSetCookieHeader, toCookieOptions } from 'better-auth/cookies';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { createAuth, type Auth } from './auth.ts';
import { connect, type Database } from './db/index.ts';
import { requireEnv } from './env.ts';

// The app's database and Better Auth are made at the first request that needs
// them, so that building the app, which imports the pages' server code, needs
// neither a database nor a secret. Only the app imports this module.

let db: Database | undefined;
let betterAuth: Auth | undefined;

/** The app's database. */
export function database(): Database {
	return (db ??= connect(requireEnv('DATABASE_URL')));
}

/**
 * Better Auth, on the app's database, letting it set its cookies through
 * SvelteKit's, as the hook and the form actions call it.
 */
export function auth(): Auth {
	return (betterAuth ??= createAuth(database(), [sveltekitCookies(getRequestEvent)]));
}

/**
 * Calls one of Better Auth's endpoints, such as `/sign-in/email`, through its
 * HTTP handler, with the request's own headers, as if the browser had sent
 * this body to it, and gives the handler's answer. Better Auth's rate limiting
 * applies there, keyed by the client's address that the request carries, as
 * it does not to calls to its API made on the server; the cookies that the
 * answer sets go to the browser, as the API's would.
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
	const answer = await auth().handler(
		new Request(new URL(`/api/auth${path}`, event.url), {
			method: 'POST',
			headers,
			body: JSON.stringify(body)
		})
	);
	const cookies = answer.headers.get('set-cookie');
	if (cookies) {
		for (const [name, attributes] of parseSetCookieHeader(cookies)) {
			event.cookies.set(name, attributes.value, {
				...toCookieOptions(attributes),
				path: attributes.path || '/'
			});
		}
	}
	return answer;
}

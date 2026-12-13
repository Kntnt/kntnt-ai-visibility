import { getRequestEvent } from '$app/server';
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

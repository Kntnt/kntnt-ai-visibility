import type { BetterAuthPlugin, Logger } from 'better-auth';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { organization } from 'better-auth/plugins/organization';
import { reasonOf, type Database } from '#lib/server/db/index.ts';
import { publicAddress } from '#lib/server/env.ts';
import { log as appLog, type Log } from '#lib/server/log.ts';
import { longestPassword, shortestPassword } from '#lib/passwords.ts';

/** How long a session lasts from when it is made or renewed, in seconds: 30 days. */
const sessionLifetime = 30 * 24 * 60 * 60;

/**
 * Better Auth, with its organisation plugin, on the database. Users sign in
 * with email and password, and are made only on the server, by the set-up
 * page and by administrators, so Better Auth's own sign-up is switched off.
 * Its secret, which signs the sessions, is `BETTER_AUTH_SECRET` in the
 * environment, which Better Auth reads by itself.
 *
 * The organisation plugin's table is named `organisation` in the database,
 * while Better Auth's names in code keep their American spelling.
 *
 * The plugins given go last, such as the one with which the app lets Better
 * Auth set cookies in its form actions, which must be the last of all.
 */
export function createAuth(db: Database, plugins: BetterAuthPlugin[] = []) {
	return betterAuth({
		// The installation's public address, so that Better Auth knows its own
		// address behind Caddy.
		baseURL: publicAddress(),
		database: drizzleAdapter(db, { provider: 'pg' }),
		emailAndPassword: {
			enabled: true,
			disableSignUp: true,
			minPasswordLength: shortestPassword,
			maxPasswordLength: longestPassword
		},
		// A session lasts 30 days. Used a day or more after it was made or last
		// renewed, it is renewed for another 30, so that its expiry, in the
		// database and in the cookie, moves at most once a day. Its cookie is
		// Better Auth's, which is secure where the public address is HTTPS.
		// Every request reads the session from the database, never from a cache
		// in a cookie, so that a session ended by deleting its row, as removing
		// a user does, stops working at the user's next request.
		session: {
			expiresIn: sessionLifetime,
			updateAge: 24 * 60 * 60,
			cookieCache: { enabled: false }
		},
		// Better Auth's rate limiting, on wherever the tool runs, not only where
		// NODE_ENV is production, with its own limits: its stricter ones for
		// sign-in allow three attempts from one address in ten seconds. It keeps
		// its counts in the app's memory, and limits only what comes through its
		// HTTP handler, not calls to its API made on the server, so the app
		// signs users in through the handler (`throughHandler` in app.ts).
		rateLimit: { enabled: true },
		// An error of its own, such as the database's, Better Auth throws to the
		// app's code that called it, which logs it once, with a reference, by
		// the database's own reason; otherwise it would write the failed query
		// to standard error, with its values, a session's token among them.
		onAPIError: { throw: true },
		logger: authLogger(appLog),
		advanced: {
			ipAddress: {
				// The client's address, as Caddy forwards it. Caddy drops any
				// X-Forwarded-For that a client sends and gives the address that the
				// request came from, which Better Auth then takes as the only one.
				ipAddressHeaders: ['x-forwarded-for']
			}
		},
		plugins: [
			organization({
				schema: {
					organization: {
						modelName: 'organisation',
						additionalFields: {
							// The organisation's time zone decides when its runs start and which day they belong to.
							timeZone: { type: 'string', required: true, defaultValue: 'UTC' },
							// The endings that may follow a name variant in a mention, the genitive s by default,
							// as in a settings file that gives none.
							endings: { type: 'string[]', required: true, defaultValue: ['s'] },
							// The first day, as `YYYY-MM-DD` in its time zone, whose answers count in the metrics,
							// or null for none. Text, since Better Auth's dates are timestamps, not days.
							measurementStart: { type: 'string', required: false }
						}
					}
				}
			}),
			...plugins
		]
	});
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Better Auth's logger, through the log module: each of Better Auth's
 * warnings and errors as a line of the app's, at its level, such as
 * `error app: Better Auth: Failed to delete session from database: <reason>`,
 * with the reason of an error that it gives, by `reasonOf`, never the query
 * that Drizzle wraps a database error in.
 */
export function authLogger(log: Log): Logger {
	return {
		level: 'warn',
		log(level, message, ...details: unknown[]) {
			if (level !== 'warn' && level !== 'error') return;
			const error = details.find((detail) => detail instanceof Error);
			log[level]('app', `Better Auth: ${message}${error ? `: ${reasonOf(error)}` : ''}`);
		}
	};
}

import type { BetterAuthPlugin } from 'better-auth';
import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { organization } from 'better-auth/plugins/organization';
import type { Database } from '#lib/server/db/index.ts';
import { publicAddress } from '#lib/server/env.ts';
import { longestPassword, shortestPassword } from '#lib/passwords.ts';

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

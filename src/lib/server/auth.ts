import { betterAuth } from 'better-auth/minimal';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { organization } from 'better-auth/plugins/organization';
import { connect } from '#lib/server/db/index.ts';
import { requireEnv } from '#lib/server/env.ts';

/**
 * Better Auth, with its organisation plugin. In the first stage it only
 * defines Better Auth's tables, which `pnpm auth:schema` writes to
 * `db/auth.schema.ts`; sign-in comes with the interface.
 *
 * The organisation plugin's table is named `organisation` in the database,
 * while Better Auth's names in code keep their American spelling.
 */
export const auth = betterAuth({
	database: drizzleAdapter(connect(requireEnv('DATABASE_URL')), { provider: 'pg' }),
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
		})
	]
});

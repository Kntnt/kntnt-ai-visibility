import { createAuth } from '#lib/server/auth.ts';
import { connect } from '#lib/server/db/index.ts';
import { requireEnv } from '#lib/server/env.ts';

/**
 * Better Auth as `pnpm auth:schema` reads it, to write its tables, with
 * those of its plugins, into `auth.schema.ts`. Nothing else imports it.
 */
export const auth = createAuth(connect(requireEnv('DATABASE_URL')));

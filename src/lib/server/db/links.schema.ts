// The links that `link` and the administrators make, with which a person sets
// the tool up or chooses a password.
import { sql } from 'drizzle-orm';
import { check, index, pgEnum, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { user } from './auth.schema.ts';

/** What a link is for: setting up the tool, or choosing a user's password. */
export const linkPurpose = pgEnum('link_purpose', ['set-up', 'password']);

/**
 * A link that works once, until it expires or a new one for the same purpose,
 * and the same user, replaces it. It carries a token in its fragment, of
 * which only a hash is kept, so that the database never holds a link that works.
 */
export const link = pgTable(
	'link',
	{
		id: uuid().primaryKey().defaultRandom(),
		purpose: linkPurpose().notNull(),
		/** The user who chooses a password with it; none for a set-up link. */
		userId: text().references(() => user.id, { onDelete: 'cascade' }),
		/** The SHA-256 of the token, in hexadecimal. */
		tokenHash: text().notNull().unique(),
		expiresAt: timestamp({ withTimezone: true }).notNull(),
		/** When it was used, after which it works no more. */
		usedAt: timestamp({ withTimezone: true })
	},
	(t) => [
		index().on(t.userId),
		check(
			'link_user_of_password_link',
			sql`(${t.purpose} = 'password') = (${t.userId} is not null)`
		)
	]
);

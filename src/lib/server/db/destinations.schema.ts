// The destinations, which the tool sends deliveries to. They are no part of
// the settings: no change record is made of them, and the settings file
// holds none.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	integer,
	jsonb,
	pgTable,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core';
import type { DeliveryFailure } from '../../../worker/destinations/send.ts';
import { organisation } from './auth.schema.ts';

/** The user who changed a destination last, with their name as it was then, so that it outlives them. */
export interface ChangedBy {
	id: string;
	name: string;
}

/**
 * An address on the internet, outside the tool, that the tool sends each
 * complete day to, from a first day of its own, with a secret that signs the
 * deliveries, and how far it has got.
 */
export const destination = pgTable(
	'destination',
	{
		id: uuid().primaryKey().defaultRandom(),
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		/** A name of the destination's own, unique in the organisation. */
		name: text().notNull(),
		/** The address the deliveries are POSTed to, which is checked when saved and at each delivery. */
		address: text().notNull(),
		/**
		 * The secret that signs the deliveries, sealed with the key secret
		 * (`src/worker/destinations/secret.ts`). It is never shown but when asked for.
		 */
		sealedSecret: text().notNull(),
		/** The first day it gets, in the organisation's time zone, as chosen when it was added. */
		firstDay: date({ mode: 'string' }).notNull(),
		/** Whether it gets each day's answers with their hits, beside the daily counts. */
		getsAnswers: boolean().notNull(),
		/** Whether it gets revisions, or keeps what was delivered. */
		getsRevisions: boolean().notNull(),
		/** A destination switched off gets nothing until it is switched on again. */
		switchedOn: boolean().notNull(),
		/** The next day to deliver: its progress, which starts at its first day. */
		nextDay: date({ mode: 'string' }).notNull(),
		/**
		 * The id of the delivery being made, which it keeps each time it is
		 * tried again, so that a receiver can discard a duplicate; none once it
		 * is taken. Whatever sets the progress back must clear it, so that the
		 * next delivery gets an id of its own.
		 */
		deliveryId: uuid(),
		/** The attempts at the delivery being made, which start again at 0 once it succeeds. */
		attempts: integer().notNull().default(0),
		/** Since when its deliveries have been failing, or none while they succeed. */
		failingSince: timestamp({ withTimezone: true }),
		/** Why its latest delivery failed: the receiver's status or the network's error, never what the receiver answered. */
		latestError: jsonb().$type<DeliveryFailure>(),
		/** When it last took a delivery. */
		lastDeliveredAt: timestamp({ withTimezone: true }),
		/** When it was added or last changed, as its secret made anew or it was switched off or on. */
		changedAt: timestamp({ withTimezone: true }).notNull(),
		changedBy: jsonb().$type<ChangedBy>().notNull()
	},
	(t) => [
		unique().on(t.organisationId, t.name),
		check('destination_attempts', sql`${t.attempts} >= 0`)
	]
);

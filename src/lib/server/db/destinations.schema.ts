// The destinations, which the tool sends deliveries to, with the days
// delivered to each, and the organisation's noted days, which the revisions
// are found by. They are no part of the settings: no change record is made of
// them, and the settings file holds none.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uuid
} from 'drizzle-orm/pg-core';
import type { MadeAfter } from '../../../worker/destinations/revisions.ts';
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
		 * is taken. Whatever sets the progress back clears it, with the rest of
		 * the delivery being made (`noDeliveryBeingMade`), so that the next
		 * delivery gets an id of its own.
		 */
		deliveryId: uuid(),
		/**
		 * The body of the delivery being made, as the JSON it was first sent as,
		 * which is sent unchanged each time it is tried again, so that its id
		 * always stands for the same content; none once it is taken. A change
		 * made meanwhile follows as a revision.
		 */
		deliveryBody: text(),
		/** What the delivery being made was made after, which the day delivered keeps once it is taken. */
		deliveryMadeAfter: jsonb().$type<MadeAfter>(),
		/**
		 * The day of the delivery being made, where it is a revision; none where
		 * it is the next day. It is kept, with the delivery's id, while the
		 * revision is tried again, so that nothing else is sent meanwhile.
		 */
		revisionDay: date({ mode: 'string' }),
		/** The attempts at the delivery being made, which start again at 0 once it succeeds. */
		attempts: integer().notNull().default(0),
		/**
		 * When the delivery being made, which failed, is tried again, after a
		 * pause that grows with its attempts (`src/worker/destinations/retries.ts`);
		 * none while it hasn't failed. Whatever sets the progress back clears it,
		 * so that the delivery made then is tried at once, and so does a change
		 * that may mend the destination: a new address or secret, or switching
		 * it on (`noPause`).
		 */
		retryAt: timestamp({ withTimezone: true }),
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
		check('destination_attempts', sql`${t.attempts} >= 0`),
		// A delivery being made has its id, its body and what it was made after, or none of them.
		check(
			'destination_delivery_being_made',
			sql`num_nonnulls(${t.deliveryId}, ${t.deliveryBody}, ${t.deliveryMadeAfter}) in (0, 3)`
		)
	]
);

/**
 * No pause before the delivery being made is tried again: what a change that
 * may mend a destination sets, so that the next minute's planning tries it.
 * Since when it has been failing, and its latest error, stay until a
 * delivery succeeds.
 */
export const noPause = { attempts: 0, retryAt: null } as const;

/**
 * No delivery being made, nor any pause before it: what everything that sets
 * a destination's progress back, or sets a delivery aside, sets, and what a
 * delivery taken leaves, so that the next delivery is made anew, with an id
 * of its own, and tried at once.
 */
export const noDeliveryBeingMade = {
	deliveryId: null,
	deliveryBody: null,
	deliveryMadeAfter: null,
	revisionDay: null,
	...noPause
} as const;

/**
 * A day delivered to a destination, by the latest delivery of it that the
 * receiver took, of whatever kind: digests of what it held, which a revision
 * is found by, and what it was sent with.
 */
export const dayDelivered = pgTable(
	'day_delivered',
	{
		destinationId: uuid()
			.notNull()
			.references(() => destination.id, { onDelete: 'cascade' }),
		/** As `YYYY-MM-DD`, in the organisation's time zone. */
		day: date({ mode: 'string' }).notNull(),
		/** A digest of the daily counts sent, which knows each row by the ids it gives, never by a name. */
		countsDigest: text().notNull(),
		/** A digest of the hits of the answers sent, by their ids, or none where no answers were sent. */
		hitsDigest: text(),
		/** The version of the rules for a hit that the hits sent were found by. */
		rulesVersion: integer().notNull(),
		/**
		 * The number of the organisation's latest change record as it was sent,
		 * or none where it had none, so that a revision's causes are the records
		 * after it.
		 */
		lastChangeRecord: integer(),
		/**
		 * How many times the day had been noted as it was sent, or as it was last
		 * found the same as sent, so that a note after that tells that it may
		 * have changed.
		 */
		timesNoted: integer().notNull(),
		/** When it was last sent. */
		sentAt: timestamp({ withTimezone: true }).notNull()
	},
	(t) => [
		primaryKey({ columns: [t.destinationId, t.day] }),
		check('day_delivered_times_noted', sql`${t.timesNoted} >= 0`)
	]
);

/**
 * A day of the organisation whose hits or daily counts may have changed, as
 * the analysis notes the days of the answers it analyses, and a change of the
 * measurement start the days between its old and its new place. The
 * deliveries compare a noted day with what each destination got of it.
 */
export const notedDay = pgTable(
	'noted_day',
	{
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		/** As `YYYY-MM-DD`, in the organisation's time zone. */
		day: date({ mode: 'string' }).notNull(),
		/** How many times it has been noted, which only grows. */
		times: integer().notNull().default(1)
	},
	(t) => [
		primaryKey({ columns: [t.organisationId, t.day] }),
		check('noted_day_times', sql`${t.times} >= 1`)
	]
);

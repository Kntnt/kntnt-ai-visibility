import { randomUUID } from 'node:crypto';
import { and, asc, eq, getTableColumns, isNotNull, lt, lte, max, ne, sql } from 'drizzle-orm';
import { dayBefore, daysFrom } from '#lib/days.ts';
import { dayIn } from './clock.ts';
import type { Database, Executor } from './db/index.ts';
import {
	answer,
	call,
	dayDelivered,
	destination,
	noDeliveryBeingMade,
	noPause,
	organisation,
	run,
	type ChangedBy
} from './db/schema.ts';
import { deliveredOrganisation, testDelivery } from '../../worker/destinations/format.ts';
import { makeSecret, openSecret, sealSecret } from '../../worker/destinations/secret.ts';
import {
	send,
	type DeliveryFailure,
	type SendOptions,
	type SendOutcome
} from '../../worker/destinations/send.ts';

// The organisation's destinations, as administrators and integrators connect
// them in Destinations. They are no part of the settings: each change takes
// effect at once and makes no change record. Each destination's secret is
// made here, stored sealed with the key secret, and opened only to be shown
// when asked for, or to sign a delivery.

/** A destination, as Destinations lists it, which says nothing of its secret but whether it can be read. */
export interface ListedDestination {
	id: string;
	name: string;
	address: string;
	firstDay: string;
	getsAnswers: boolean;
	getsRevisions: boolean;
	switchedOn: boolean;
	/** Whether its secret can be read with the key secret, without which nothing can be delivered. */
	secretReadable: boolean;
	/** Its progress: the next day to deliver, when it last took a delivery, and since when and why it fails, if it does. */
	nextDay: string;
	/** The last day delivered before its next day, or null where it has taken none of them. */
	lastDay: string | null;
	/** How many days before today, in the organisation's time zone, wait to be delivered, from its next day on. */
	daysWaiting: number;
	lastDeliveredAt: Date | null;
	failingSince: Date | null;
	latestError: DeliveryFailure | null;
	changedAt: Date;
	/** The name of the user who changed it last, as it was then. */
	changedBy: string;
}

/** The organisation's destinations, by name, with how far each has got now. */
export async function listDestinations(
	db: Executor,
	organisationId: string,
	keySecret: string | undefined,
	now: Date
): Promise<ListedDestination[]> {
	const [{ timeZone }] = await db
		.select({ timeZone: organisation.timeZone })
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	const yesterday = dayBefore(dayIn(timeZone, now));
	// The last day delivered before the next day, which is the day before it,
	// unless everything was sent again from a day never delivered before.
	const lastDay = db
		.select({ day: max(dayDelivered.day) })
		.from(dayDelivered)
		.where(
			and(eq(dayDelivered.destinationId, destination.id), lt(dayDelivered.day, destination.nextDay))
		);
	const rows = await db
		.select({ ...getTableColumns(destination), lastDay: sql<string | null>`(${lastDay})` })
		.from(destination)
		.where(eq(destination.organisationId, organisationId))
		.orderBy(asc(sql`lower(${destination.name})`), asc(destination.name));
	return rows.map((row) => ({
		id: row.id,
		name: row.name,
		address: row.address,
		firstDay: row.firstDay,
		getsAnswers: row.getsAnswers,
		getsRevisions: row.getsRevisions,
		switchedOn: row.switchedOn,
		secretReadable: openSecret(keySecret, row.id, row.sealedSecret) !== undefined,
		nextDay: row.nextDay,
		lastDay: row.lastDay,
		daysWaiting: row.nextDay <= yesterday ? daysFrom(row.nextDay, yesterday) : 0,
		lastDeliveredAt: row.lastDeliveredAt,
		failingSince: row.failingSince,
		latestError: row.latestError,
		changedAt: row.changedAt,
		changedBy: row.changedBy.name
	}));
}

/** How long a destination must have been failing before every page warns of it, in milliseconds. */
export const warnAfter = 60 * 60_000;

/**
 * What every page warns of, to every user: the destinations switched on
 * whose deliveries have been failing for an hour or more, by name, each with
 * since when, in the organisation's time zone, which the warning gives it in.
 */
export interface DeliveryWarning {
	timeZone: string;
	failing: { name: string; since: Date }[];
}

/**
 * The warning that every page shows now, or none where no destination
 * switched on has been failing for an hour. A destination switched off waits,
 * and fails no more meanwhile.
 */
export async function deliveryWarning(
	db: Executor,
	organisationId: string,
	now: Date
): Promise<DeliveryWarning | undefined> {
	const failing = await db
		.select({
			name: destination.name,
			since: destination.failingSince,
			timeZone: organisation.timeZone
		})
		.from(destination)
		.innerJoin(organisation, eq(organisation.id, destination.organisationId))
		.where(
			and(
				eq(destination.organisationId, organisationId),
				eq(destination.switchedOn, true),
				isNotNull(destination.failingSince),
				lte(destination.failingSince, new Date(now.getTime() - warnAfter))
			)
		)
		.orderBy(asc(sql`lower(${destination.name})`), asc(destination.name));
	if (failing.length === 0) return undefined;
	return {
		timeZone: failing[0].timeZone,
		failing: failing.map(({ name, since }) => ({ name, since: since! }))
	};
}

/**
 * The days that a new destination's first day can be: today, in the
 * organisation's time zone, and the first day with an answer, if there is one.
 * A day of one's own choice can be no earlier than the first day with an
 * answer, or than today where there is none.
 */
export interface FirstDays {
	today: string;
	firstAnswer: string | null;
	timeZone: string;
}

/** The days that a new destination's first day can be, now. */
export async function firstDaysOf(
	db: Executor,
	organisationId: string,
	now: Date
): Promise<FirstDays> {
	const [{ timeZone }] = await db
		.select({ timeZone: organisation.timeZone })
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	const firstAnswer = await firstAnswerOf(db, organisationId);
	return { today: dayIn(timeZone, now), firstAnswer, timeZone };
}

/** The organisation's first day with an answer, or null where it has none yet. */
async function firstAnswerOf(db: Executor, organisationId: string): Promise<string | null> {
	const [{ first }] = await db
		.select({ first: sql<string | null>`min(${run.day})` })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(eq(run.organisationId, organisationId));
	return first;
}

/**
 * What Destinations shows: the destinations, the days that a new one's first
 * day can be, and whether a key secret is set, without which none can be
 * added.
 */
export interface DestinationsPage {
	destinations: ListedDestination[];
	firstDays: FirstDays;
	keySecret: boolean;
}

/** What a destination is saved with, beside its first day, which only adding it sets. */
export interface DestinationValues {
	name: string;
	/** Its address, checked already. */
	address: string;
	getsAnswers: boolean;
	getsRevisions: boolean;
}

/** Who acts on a destination of the organisation's, such as by changing it, and when. */
export interface Acting {
	organisationId: string;
	by: ChangedBy;
	at: Date;
}

/**
 * Adds a destination, switched on, with a new secret, sealed with the key
 * secret, and its progress at its first day, unless another destination of
 * the organisation has its name, in any case. Gives the secret, to show.
 */
export async function addDestination(
	db: Executor,
	{
		organisationId,
		by,
		at,
		values,
		firstDay,
		keySecret
	}: Acting & { values: DestinationValues; firstDay: string; keySecret: string }
): Promise<{ status: 'added'; id: string; secret: string } | { status: 'name in use' }> {
	if (await nameInUse(db, organisationId, values.name)) return { status: 'name in use' };
	const id = randomUUID();
	const secret = makeSecret();
	const added = await db
		.insert(destination)
		.values({
			id,
			organisationId,
			...values,
			sealedSecret: sealSecret(keySecret, id, secret),
			firstDay,
			nextDay: firstDay,
			switchedOn: true,
			changedAt: at,
			changedBy: by
		})
		.onConflictDoNothing()
		.returning({ id: destination.id });
	return added.length === 0 ? { status: 'name in use' } : { status: 'added', id, secret };
}

/**
 * Changes a destination's name, address and choices, which keeps its
 * progress, unless another destination of the organisation has the name, in
 * any case. A new address may mend a destination that fails, so it ends the
 * pause before the delivery being made is tried again, which the next
 * minute's planning then tries.
 */
export async function changeDestination(
	db: Executor,
	{ organisationId, by, at, id, values }: Acting & { id: string; values: DestinationValues }
): Promise<'changed' | 'gone' | 'name in use'> {
	if (await nameInUse(db, organisationId, values.name, id)) return 'name in use';
	try {
		const sameAddress = sql`${destination.address} = ${values.address}`;
		const changed = await db
			.update(destination)
			.set({
				...values,
				attempts: sql`case when ${sameAddress} then ${destination.attempts} else ${noPause.attempts} end`,
				retryAt: sql`case when ${sameAddress} then ${destination.retryAt} end`,
				changedAt: at,
				changedBy: by
			})
			.where(ofOrganisation(organisationId, id))
			.returning({ id: destination.id });
		return changed.length === 0 ? 'gone' : 'changed';
	} catch (error) {
		if (isUniqueViolation(error)) return 'name in use';
		throw error;
	}
}

/**
 * Switches a destination on, so that it goes on where it stopped, at once,
 * since whoever switches it on has mended it, or off, so that it waits.
 */
export async function switchDestination(
	db: Executor,
	{ organisationId, by, at, id, on }: Acting & { id: string; on: boolean }
): Promise<'switched' | 'gone'> {
	const switched = await db
		.update(destination)
		.set({ switchedOn: on, ...(on && noPause), changedAt: at, changedBy: by })
		.where(ofOrganisation(organisationId, id))
		.returning({ id: destination.id });
	return switched.length === 0 ? 'gone' : 'switched';
}

/**
 * What came of sending everything again from a day: the progress set back,
 * or refused since the day is before the first day with an answer, or after
 * the next day to deliver, which would skip the days between; or the
 * destination is gone.
 */
export type SentAgain =
	| { status: 'set back' }
	| { status: 'too early'; earliest: string }
	| { status: 'too late'; latest: string }
	| { status: 'gone' };

/**
 * Sends everything to a destination again from a day: sets its progress back
 * to the day, which can be no earlier than the first day with an answer, or
 * than its next day where there is none, and no later than its next day. Each
 * day from it is then delivered again, oldest first, as `again` where it was
 * delivered before and as `day` where not. The delivery being made, if any,
 * is set aside, with its attempts, so that the next delivery has an id of its
 * own and is tried at once.
 */
export async function sendEverythingAgain(
	db: Database,
	{ organisationId, by, at, id, from }: Acting & { id: string; from: string }
): Promise<SentAgain> {
	const earliest = await firstAnswerOf(db, organisationId);
	return db.transaction(async (tx) => {
		const [found] = await tx
			.select({ nextDay: destination.nextDay })
			.from(destination)
			.where(ofOrganisation(organisationId, id))
			.for('update');
		if (!found) return { status: 'gone' };
		if (from < (earliest ?? found.nextDay)) {
			return { status: 'too early', earliest: earliest ?? found.nextDay };
		}
		if (from > found.nextDay) return { status: 'too late', latest: found.nextDay };
		await tx
			.update(destination)
			.set({ nextDay: from, ...noDeliveryBeingMade, changedAt: at, changedBy: by })
			.where(eq(destination.id, id));
		return { status: 'set back' };
	});
}

/** Removes a destination, which is sent nothing more. */
export async function removeDestination(
	db: Executor,
	{ organisationId, id }: { organisationId: string; id: string }
): Promise<'removed' | 'gone'> {
	const removed = await db
		.delete(destination)
		.where(ofOrganisation(organisationId, id))
		.returning({ id: destination.id });
	return removed.length === 0 ? 'gone' : 'removed';
}

/** A destination's secret, opened to be shown, unless it can't be read, or the destination is gone. */
export async function secretOf(
	db: Executor,
	{
		organisationId,
		id,
		keySecret
	}: { organisationId: string; id: string; keySecret: string | undefined }
): Promise<{ status: 'secret'; secret: string } | { status: 'unreadable' } | { status: 'gone' }> {
	const [found] = await db
		.select({ sealed: destination.sealedSecret })
		.from(destination)
		.where(ofOrganisation(organisationId, id));
	if (!found) return { status: 'gone' };
	const secret = openSecret(keySecret, id, found.sealed);
	return secret === undefined ? { status: 'unreadable' } : { status: 'secret', secret };
}

/**
 * Makes a destination a new secret, which replaces its old one at once, so
 * that a delivery signed with the old one is no longer sent, and the delivery
 * being made is tried with it at the next minute. Gives it, to show.
 */
export async function makeNewSecret(
	db: Executor,
	{ organisationId, by, at, id, keySecret }: Acting & { id: string; keySecret: string }
): Promise<{ status: 'made'; secret: string } | { status: 'gone' }> {
	const secret = makeSecret();
	const made = await db
		.update(destination)
		.set({
			sealedSecret: sealSecret(keySecret, id, secret),
			...noPause,
			changedAt: at,
			changedBy: by
		})
		.where(ofOrganisation(organisationId, id))
		.returning({ id: destination.id });
	return made.length === 0 ? { status: 'gone' } : { status: 'made', secret };
}

/**
 * Sends a destination a test delivery, of the kind `test`, through the same
 * sender as every delivery: to its address as saved, or to the one given,
 * as entered before saving, and with its secret as saved. Gives what it came
 * to, or that the destination is gone.
 */
export async function sendTestDelivery(
	db: Executor,
	{
		organisationId,
		id,
		address,
		keySecret,
		...sending
	}: {
		organisationId: string;
		id: string;
		address?: string;
		keySecret: string | undefined;
	} & SendOptions
): Promise<SendOutcome | 'gone'> {
	const [found] = await db
		.select({ address: destination.address, sealed: destination.sealedSecret })
		.from(destination)
		.where(ofOrganisation(organisationId, id));
	if (!found) return 'gone';
	return send(
		{ address: address ?? found.address, secret: openSecret(keySecret, id, found.sealed) },
		testDelivery(await deliveredOrganisation(db, organisationId)),
		sending
	);
}

/** Whether another destination of the organisation than the one given has the name, in any case. */
async function nameInUse(
	db: Executor,
	organisationId: string,
	name: string,
	except?: string
): Promise<boolean> {
	const [found] = await db
		.select({ id: destination.id })
		.from(destination)
		.where(
			and(
				eq(destination.organisationId, organisationId),
				sql`lower(${destination.name}) = lower(${name})`,
				except === undefined ? undefined : ne(destination.id, except)
			)
		);
	return found !== undefined;
}

/** The destination of the id, among the organisation's, where the id is one. */
function ofOrganisation(organisationId: string, id: string) {
	return and(
		eq(destination.organisationId, organisationId),
		isUuid(id) ? eq(destination.id, id) : sql`false`
	);
}

const isUuid = (text: string) =>
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(text);

/** Whether the database refused a row for a value that must be unique. */
function isUniqueViolation(error: unknown): boolean {
	const cause = error instanceof Error ? error.cause : undefined;
	return (cause as { code?: string } | undefined)?.code === '23505';
}

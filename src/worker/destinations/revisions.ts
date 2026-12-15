// The days delivered to each destination, and the revisions found by them.
// Each delivery of a day that a receiver takes, of whatever kind, is kept
// with digests of what it held, and with what it was sent after: how many
// times the day had been noted, the organisation's latest change record and
// the version of the rules. A day noted since it was sent is compared with
// it, and goes again as a revision, to a destination that gets them, where
// its daily counts differ, or the hits of its answers, where the destination
// gets them.
import { and, asc, eq, gt, lt, max, sql } from 'drizzle-orm';
import { rulesVersion } from '#lib/analysis/index.ts';
import type { Database, Executor } from '#lib/server/db/index.ts';
import { changeRecord, dayDelivered, notedDay } from '#lib/server/db/schema.ts';
import { affectsHits } from '../settings/changes.ts';
import { digestsOf } from './digests.ts';
import {
	changeRecordsAfter,
	dayDelivery,
	type DayDelivery,
	type RevisionCauses
} from './format.ts';

/** Whether the day was sent to the destination before, by a delivery that its receiver took. */
export async function sentBefore(
	db: Executor,
	destinationId: string,
	day: string
): Promise<boolean> {
	const [sent] = await db
		.select({ day: dayDelivered.day })
		.from(dayDelivered)
		.where(and(eq(dayDelivered.destinationId, destinationId), eq(dayDelivered.day, day)));
	return sent !== undefined;
}

/**
 * What a day's delivery is made after, read before it is made, so that a
 * change made while it is being made is compared again, and causes the
 * revision that follows: how many times the day had been noted, and the
 * organisation's latest change record.
 */
export interface MadeAfter {
	timesNoted: number;
	lastChangeRecord: number | null;
}

/** What a day's delivery is made after, now. */
export async function madeAfter(
	db: Executor,
	organisationId: string,
	day: string
): Promise<MadeAfter> {
	const [noted] = await db
		.select({ times: notedDay.times })
		.from(notedDay)
		.where(and(eq(notedDay.organisationId, organisationId), eq(notedDay.day, day)));
	return {
		timesNoted: noted?.times ?? 0,
		lastChangeRecord: await lastChangeRecordOf(db, organisationId)
	};
}

/**
 * Keeps the day's delivery as what the destination got of the day, sent at
 * the time given, in place of what it got before. Call it once its receiver
 * has taken the delivery.
 */
export async function keepDelivered(
	tx: Executor,
	destinationId: string,
	delivery: DayDelivery,
	{ timesNoted, lastChangeRecord }: MadeAfter,
	sentAt: Date
): Promise<void> {
	const { counts, hits } = digestsOf(delivery);
	const values = {
		countsDigest: counts,
		hitsDigest: hits,
		rulesVersion,
		lastChangeRecord,
		timesNoted,
		sentAt
	};
	await tx
		.insert(dayDelivered)
		.values({ destinationId, day: delivery.day, ...values })
		.onConflictDoUpdate({ target: [dayDelivered.destinationId, dayDelivered.day], set: values });
}

/** The destination, as the revisions need it. */
export interface Revised {
	id: string;
	organisationId: string;
	getsAnswers: boolean;
	nextDay: string;
}

/** What the destination got of a day, as kept, and how many times the day has been noted. */
interface Sent {
	day: string;
	countsDigest: string;
	hitsDigest: string | null;
	rulesVersion: number;
	lastChangeRecord: number | null;
	timesNoted: number;
}

/** The columns of what a destination got of a day, as kept. */
const sentColumns = {
	day: dayDelivered.day,
	countsDigest: dayDelivered.countsDigest,
	hitsDigest: dayDelivered.hitsDigest,
	rulesVersion: dayDelivered.rulesVersion,
	lastChangeRecord: dayDelivered.lastChangeRecord
};

/** A revision of a day, as it is to be sent now, with what it is made after. */
export interface Revision {
	delivery: DayDelivery;
	madeAfter: MadeAfter;
}

/**
 * Whether a day delivered to the destination, before its next day, has been
 * noted since it was sent or last compared, and may be due a revision.
 */
export async function revisionsNoted(db: Executor, destination: Revised): Promise<boolean> {
	const [found] = await notedSince(db, destination).limit(1);
	return found !== undefined;
}

/**
 * The oldest revision due to the destination, as it is to be sent now: the
 * oldest day delivered to it, before its next day, that has been noted since
 * it was sent and differs now from what it got. A day noted that is the same
 * as it got is kept as compared. The days noted wait while the oldest of them
 * is not complete, as while its answers are being analysed again. It stops
 * between days when the signal is aborted.
 */
export async function dueRevision(
	db: Database,
	destination: Revised,
	isComplete: (day: string) => Promise<boolean>,
	signal: AbortSignal
): Promise<Revision | undefined> {
	for (const sent of await notedSince(db, destination)) {
		if (signal.aborted || !(await isComplete(sent.day))) return undefined;
		const madeAfter = {
			timesNoted: sent.timesNoted,
			lastChangeRecord: await lastChangeRecordOf(db, destination.organisationId)
		};
		const delivery = await revisionOf(db, destination, sent);
		const digests = digestsOf(delivery);
		// A day sent without its answers sent no hits to compare.
		const hitsDiffer =
			destination.getsAnswers && sent.hitsDigest !== null && digests.hits !== sent.hitsDigest;
		if (digests.counts !== sent.countsDigest || hitsDiffer) return { delivery, madeAfter };
		await db
			.update(dayDelivered)
			.set({ timesNoted: sent.timesNoted })
			.where(
				and(
					eq(dayDelivered.destinationId, destination.id),
					eq(dayDelivered.day, sent.day),
					lt(dayDelivered.timesNoted, sent.timesNoted)
				)
			);
	}
	return undefined;
}

/**
 * The revision of the day, as it is to be sent now, where it was sent to the
 * destination before, as when the revision being made is tried again.
 */
export async function revisionOfDay(
	db: Database,
	destination: Revised,
	day: string
): Promise<Revision | undefined> {
	const [sent] = await db
		.select({
			...sentColumns,
			timesNoted: sql<number>`coalesce(${notedDay.times}, ${dayDelivered.timesNoted})`
		})
		.from(dayDelivered)
		.leftJoin(
			notedDay,
			and(
				eq(notedDay.organisationId, destination.organisationId),
				eq(notedDay.day, dayDelivered.day)
			)
		)
		.where(and(eq(dayDelivered.destinationId, destination.id), eq(dayDelivered.day, day)));
	if (!sent) return undefined;
	const madeAfter = {
		timesNoted: sent.timesNoted,
		lastChangeRecord: await lastChangeRecordOf(db, destination.organisationId)
	};
	return { delivery: await revisionOf(db, destination, sent), madeAfter };
}

/**
 * The days delivered to the destination, before its next day, that have been
 * noted since, oldest first, each with what it got of it and how many times
 * the day has been noted now.
 */
function notedSince(db: Executor, { id, organisationId, nextDay }: Revised) {
	return db
		.select({ ...sentColumns, timesNoted: notedDay.times })
		.from(dayDelivered)
		.innerJoin(
			notedDay,
			and(eq(notedDay.organisationId, organisationId), eq(notedDay.day, dayDelivered.day))
		)
		.where(
			and(
				eq(dayDelivered.destinationId, id),
				lt(dayDelivered.day, nextDay),
				gt(notedDay.times, dayDelivered.timesNoted)
			)
		)
		.orderBy(asc(dayDelivered.day))
		.$dynamic();
}

/** The revision of a day sent to the destination, as it is to be sent now, with its causes since it was sent. */
async function revisionOf(
	db: Database,
	{ organisationId, getsAnswers }: Revised,
	sent: Sent
): Promise<DayDelivery> {
	return dayDelivery(db, {
		organisationId,
		day: sent.day,
		answers: getsAnswers,
		kind: 'revision',
		causes: await causesOf(db, organisationId, sent)
	});
}

/**
 * What caused a revision of a day sent: the change records made since, of
 * the kinds that can change hits or daily counts, and whether the version of
 * the rules changed.
 */
async function causesOf(db: Executor, organisationId: string, sent: Sent): Promise<RevisionCauses> {
	const records = await changeRecordsAfter(db, organisationId, sent.lastChangeRecord);
	return {
		changeRecords: records.filter(
			(record) =>
				!('description' in record) && (affectsHits(record) || record.kind === 'measurement-start')
		),
		rulesChanged: sent.rulesVersion !== rulesVersion
	};
}

/** The number of the organisation's latest change record, or null where it has none. */
async function lastChangeRecordOf(db: Executor, organisationId: string): Promise<number | null> {
	const [{ number }] = await db
		.select({ number: max(changeRecord.number) })
		.from(changeRecord)
		.where(eq(changeRecord.organisationId, organisationId));
	return number;
}

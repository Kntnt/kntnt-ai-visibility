// Change records in the database: written as data with who made them, and
// read as what the words module puts into words.
import { and, desc, eq, sql } from 'drizzle-orm';
import type { ChangeData, ChangeKind, MadeBy, RecordedChange } from '#lib/change-records.ts';
import type { Executor } from './db/index.ts';
import { changeRecord } from './db/schema.ts';

/** Writes a change record of each change, dated and made by the same, in their order. */
export async function recordChanges(
	tx: Executor,
	{
		organisationId,
		recordedAt,
		madeBy
	}: { organisationId: string; recordedAt: Date; madeBy: MadeBy },
	changes: ChangeData[]
): Promise<void> {
	if (changes.length === 0) return;
	await tx.insert(changeRecord).values(
		changes.map((data) => {
			const { kind, change, item, before, after } = data as ChangeData & Partial<Values>;
			return {
				organisationId,
				recordedAt,
				kind,
				change,
				item: item ?? null,
				before: before ?? null,
				after: after ?? null,
				madeBy
			};
		})
	);
}

/** What a change record can hold beside its kind and what changed. */
interface Values {
	item: unknown;
	before: unknown;
	after: unknown;
}

/** The columns of a change record that `recordedChange` takes. */
export const recordedChangeColumns = {
	kind: changeRecord.kind,
	change: changeRecord.change,
	item: changeRecord.item,
	before: changeRecord.before,
	after: changeRecord.after,
	description: changeRecord.description
};

/** A change record as selected with `recordedChangeColumns`. */
interface StoredChange extends Values {
	kind: ChangeKind;
	change: string | null;
	description: string | null;
}

/** A change record, as selected with `recordedChangeColumns`: its data, or its description from before 0.4.0. */
export function recordedChange({
	kind,
	change,
	item,
	before,
	after,
	description
}: StoredChange): RecordedChange {
	if (change === null) return { kind, description: description! };
	return { kind, change, item, before, after } as ChangeData;
}

/** A change record as Status lists it: when it was made, who made it, and what it says. */
export interface ListedChange {
	recordedAt: Date;
	/** Who made it, or null for a record from before release 0.4.0, which says nothing of it. */
	madeBy: MadeBy | null;
	record: RecordedChange;
}

/**
 * The organisation's change records, of a kind or of every kind: the latest
 * so many, newest first, and of those made at once, the last made first,
 * with how many there are in all.
 */
export async function readChangeRecords(
	db: Executor,
	organisationId: string,
	{ kind, latest }: { kind: ChangeKind | null; latest: number }
): Promise<{ count: number; records: ListedChange[] }> {
	const which = and(
		eq(changeRecord.organisationId, organisationId),
		kind === null ? undefined : eq(changeRecord.kind, kind)
	);
	const [{ count }] = await db
		.select({ count: sql<number>`count(*)`.mapWith(Number) })
		.from(changeRecord)
		.where(which);
	const records = await db
		.select({
			recordedAt: changeRecord.recordedAt,
			madeBy: changeRecord.madeBy,
			...recordedChangeColumns
		})
		.from(changeRecord)
		.where(which)
		.orderBy(desc(changeRecord.recordedAt), desc(changeRecord.number))
		.limit(latest);
	return {
		count,
		records: records.map(({ recordedAt, madeBy, ...stored }) => ({
			recordedAt,
			madeBy,
			record: recordedChange(stored)
		}))
	};
}

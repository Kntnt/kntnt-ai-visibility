// The noted days: the days of an organisation whose hits or daily counts may
// have changed since a destination got them. The analysis notes the days of
// the answers it analyses, and a change of the measurement start the days
// between its old and its new place, each in the transaction that makes the
// change, so that a day is noted once the change can be seen. A day noted
// again counts one more time, and the deliveries compare a day with what each
// destination got of it whenever it has been noted since.
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Executor } from './db/index.ts';
import { answer, call, notedDay, run } from './db/schema.ts';

/** What a day is noted with, the first time, as the select of the days to note gives it. */
const firstTime = { times: sql<number>`1`.as('times') };

/** A day noted that was noted before is noted once more. */
const onceMore = {
	target: [notedDay.organisationId, notedDay.day],
	set: { times: sql`${notedDay.times} + 1` }
};

/** Notes the days of the answers, as the analysis does with those it has analysed. */
export async function noteDaysOf(tx: Executor, answerIds: string[]): Promise<void> {
	if (answerIds.length === 0) return;
	await tx
		.insert(notedDay)
		.select(
			tx
				.selectDistinct({ organisationId: run.organisationId, day: run.day, ...firstTime })
				.from(answer)
				.innerJoin(call, eq(call.id, answer.callId))
				.innerJoin(run, eq(run.id, call.runId))
				.where(inArray(answer.id, answerIds))
		)
		.onConflictDoUpdate(onceMore);
}

/**
 * Notes the organisation's days between the measurement start before a
 * change and after it, as a save does that moves, sets or removes it: the
 * days whose answers count after it and didn't before, or the other way
 * round. Where there was none before, or is none after, those are all the
 * days before the other. Only a day with a run can change, so only such days
 * are noted.
 */
export async function noteDaysBetween(
	tx: Executor,
	organisationId: string,
	before: string | null,
	after: string | null
): Promise<void> {
	if (before === after) return;
	const later = before === null || (after !== null && after > before) ? after! : before;
	const earlier = before === null || after === null ? null : later === after ? before : after;
	await tx
		.insert(notedDay)
		.select(
			tx
				.selectDistinct({ organisationId: run.organisationId, day: run.day, ...firstTime })
				.from(run)
				.where(
					and(
						eq(run.organisationId, organisationId),
						lt(run.day, later),
						earlier === null ? undefined : gte(run.day, earlier)
					)
				)
		)
		.onConflictDoUpdate(onceMore);
}

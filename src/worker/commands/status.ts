import { desc, eq, inArray, sql } from 'drizzle-orm';
import { call, run } from '#lib/server/db/schema.ts';
import { timeIn } from '../clock.ts';
import { findOrganisation, type Command } from '../command.ts';

/** How many of the latest runs `status` shows. */
const latestRuns = 10;

/**
 * `status <organisation>`: shows how the organisation's collection is going:
 * its latest runs, when and how each started, its status, and how its calls went.
 */
export const status: Command = async ({ db, print }, [slug]) => {
	const organisation = await findOrganisation(db, slug);
	print(`Organisation: ${organisation.name} (${organisation.slug})`);

	const callsThat = (...statuses: (typeof call.status.enumValues)[number][]) =>
		sql<number>`count(${call.id}) filter (where ${inArray(call.status, statuses)})::int`;
	const runs = await db
		.select({
			startedAt: run.startedAt,
			trigger: run.trigger,
			status: run.status,
			succeeded: callsThat('done'),
			failed: callsThat('failed'),
			// A call being made counts as still waiting for its answer.
			waiting: callsThat('waiting', 'running')
		})
		.from(run)
		.leftJoin(call, eq(call.runId, run.id))
		.where(eq(run.organisationId, organisation.id))
		.groupBy(run.id)
		.orderBy(desc(run.startedAt))
		.limit(latestRuns);

	if (runs.length === 0) {
		print('No runs yet.');
		return;
	}
	print(`The latest runs, with times in ${organisation.timeZone}:`);
	for (const r of runs) {
		const how = r.trigger === 'hand' ? 'by hand' : 'by the schedule';
		print(
			`  ${timeIn(organisation.timeZone, r.startedAt)}, ${how}, ${r.status}: ` +
				`${r.succeeded} succeeded, ${r.failed} failed, ${r.waiting} still waiting.`
		);
	}
};

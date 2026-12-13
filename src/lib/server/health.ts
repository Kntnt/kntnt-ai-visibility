import { and, count, desc, eq, max, sql } from 'drizzle-orm';
import { dayBefore } from '#lib/days.ts';
import { dayIn, timeOfDayHasCome, type Clock } from './clock.ts';
import type { Database } from './db/index.ts';
import { call, changeRecord, organisation, run, schedule } from './db/schema.ts';
import { count as countOf } from './words.ts';

/**
 * The share of failed calls, in per cent, in an organisation's latest
 * scheduled run at or over which `/health` responds with 503, unless
 * `AI_VISIBILITY_HEALTH_THRESHOLD` sets another.
 */
const defaultThreshold = 10;

/**
 * How long an organisation's scheduled run may still be missing after it has
 * become due, by its time of day or by an import that changed its schedule:
 * the worker plans every minute, and may need a little longer to get round
 * to it.
 */
const planningGrace = 10 * 60_000;

/** What `/health` works with. The app gives it the real ones; the tests give their own. */
export interface HealthServices {
	db: Database;
	clock: Clock;
	/** The environment variables, such as `process.env`. */
	env: Record<string, string | undefined>;
	/** Logs a line for whoever runs the tool. */
	log: (line: string) => void;
}

/**
 * Responds to `/health`, so that a monitor outside the server can tell whether
 * the collection is running: 200 when every organisation's scheduled run for
 * the latest day whose run is due has been made, and the share of failed
 * calls in its latest scheduled run is under the threshold; otherwise 503 with
 * the reasons. Anyone can reach it, so the response names no organisation; the
 * log does.
 */
export async function health({ db, clock, env, log }: HealthServices): Promise<Response> {
	// A threshold that is not a share would silence the alarm, so it sounds it.
	const threshold = Number(env.AI_VISIBILITY_HEALTH_THRESHOLD || defaultThreshold);
	if (!(threshold > 0 && threshold <= 100)) {
		return unhealthy([
			'AI_VISIBILITY_HEALTH_THRESHOLD must be a number of per cent over 0 and at most 100, such as 10.'
		]);
	}

	const now = new Date(clock.now());
	let organisations: Awaited<ReturnType<typeof readOrganisations>>;
	try {
		organisations = await readOrganisations(db);
	} catch (error) {
		// Drizzle wraps the driver's error, which says why.
		const { cause } = error as Error;
		log(`/health: the database cannot be reached: ${String((cause as Error)?.message ?? error)}`);
		return unhealthy(['The database cannot be reached.']);
	}

	let missing = 0;
	let failing = 0;
	for (const org of organisations) {
		const day = dueDay(org, now);
		const latest = org.latestRun;
		if (day && !(latest && latest.day >= day)) {
			missing++;
			log(
				`/health: the scheduled run of ${org.slug} for ${day}, due at ${org.timeOfDay.slice(0, 5)} in ${org.timeZone}, is missing.`
			);
		}
		if (latest && latest.failed > 0 && latest.failed * 100 >= threshold * latest.calls) {
			failing++;
			log(
				`/health: ${latest.failed} of ${latest.calls} calls (${percent(latest.failed / latest.calls)}) failed in the latest scheduled run of ${org.slug}, for ${latest.day}.`
			);
		}
	}

	const reasons: string[] = [];
	if (missing > 0)
		reasons.push(`The day’s scheduled run is missing for ${countOf(missing, 'organisation')}.`);
	if (failing > 0) {
		reasons.push(
			`${threshold}% or more of the calls failed in the latest scheduled run of ${countOf(failing, 'organisation')}.`
		);
	}
	if (reasons.length > 0) return unhealthy(reasons);
	return new Response('The collection is running.', { status: 200 });
}

/**
 * The latest day whose scheduled run is overdue in the organisation's time
 * zone: its time of day had come when the grace began, on that day or the day
 * before, by the schedule as it was imported then. Undefined if that day came
 * before the schedule was imported.
 */
function dueDay(
	{ timeZone, timeOfDay, scheduleChangedAt }: Organisation,
	now: Date
): string | undefined {
	const graceBegan = new Date(now.getTime() - planningGrace);
	if (scheduleChangedAt && scheduleChangedAt > graceBegan) return undefined;
	const day = dayIn(timeZone, graceBegan);
	if (timeOfDayHasCome(timeZone, timeOfDay, graceBegan)) return day;
	const before = dayBefore(day);
	return scheduleChangedAt && dayIn(timeZone, scheduleChangedAt) > before ? undefined : before;
}

type Organisation = Awaited<ReturnType<typeof readOrganisations>>[number];

/**
 * Every organisation with a schedule, with when its schedule last changed and
 * its latest scheduled run, if it has one, with how many of the run's calls
 * there are and how many failed.
 */
async function readOrganisations(db: Database) {
	const organisations = await db
		.select({
			id: organisation.id,
			slug: organisation.slug,
			timeZone: organisation.timeZone,
			timeOfDay: schedule.timeOfDay,
			scheduleChangedAt: max(changeRecord.recordedAt)
		})
		.from(organisation)
		.innerJoin(schedule, eq(schedule.organisationId, organisation.id))
		.leftJoin(
			changeRecord,
			and(eq(changeRecord.organisationId, organisation.id), eq(changeRecord.kind, 'schedule'))
		)
		.groupBy(organisation.id, schedule.timeOfDay);
	const latestRuns = await db
		.selectDistinctOn([run.organisationId], {
			organisationId: run.organisationId,
			day: run.day,
			calls: count(call.id),
			// A call waiting for a retry has not failed.
			failed: sql<number>`count(${call.id}) filter (where ${eq(call.status, 'failed')})`.mapWith(
				Number
			)
		})
		.from(run)
		.leftJoin(call, eq(call.runId, run.id))
		.where(eq(run.trigger, 'schedule'))
		.groupBy(run.id)
		.orderBy(run.organisationId, desc(run.startedAt));
	return organisations.map((org) => ({
		...org,
		latestRun: latestRuns.find((r) => r.organisationId === org.id)
	}));
}

const unhealthy = (reasons: string[]) => new Response(reasons.join('\n'), { status: 503 });

const percent = (share: number) =>
	share.toLocaleString('en-GB', { style: 'percent', maximumFractionDigits: 1 });

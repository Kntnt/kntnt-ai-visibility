import { and, count, desc, eq, gt, lte, max, or, sql } from 'drizzle-orm';
import { dayBefore } from '#lib/days.ts';
import { dayIn, timeIn, timeOfDayHasCome, type Clock } from './clock.ts';
import { reasonOf, type Database } from './db/index.ts';
import { analysisFailure, call, changeRecord, organisation, run, schedule } from './db/schema.ts';
import { heartbeatLimit, heartbeatTime, readHeartbeat } from './heartbeat.ts';
import type { Log } from './log.ts';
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

/**
 * How long after its run started a call still being tried counts as failed:
 * by then a provider that keeps failing has been down for a while, though the
 * call may be tried until midnight.
 */
const stillTriedLimit = 2 * 60 * 60_000;

/**
 * How long the analysis of an organisation's answers may have been failing
 * before `/health` responds with 503: the answers are uncounted meanwhile,
 * and the deliveries stand still.
 */
const analysisFailingLimit = 60 * 60_000;

/** What `/health` works with. The app gives it the real ones; the tests give their own. */
export interface HealthServices {
	db: Database;
	clock: Clock;
	/** The environment variables, such as `process.env`. */
	env: Record<string, string | undefined>;
	/** The log, for whoever runs the tool. */
	log: Log;
}

/**
 * Responds to `/health`, so that a monitor outside the server can tell whether
 * the collection is running: 200 when the worker's heartbeat is fresh, every
 * organisation's scheduled run for the latest day whose run is due has been
 * made, the share of failed calls in its latest scheduled run is under the
 * threshold, and the analysis of its answers has not failed for an hour;
 * otherwise 503 with the reasons, a line each. Anyone can reach it, so the
 * response names no organisation, and not the release; the log names the
 * organisation.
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
	let heartbeat: Awaited<ReturnType<typeof readHeartbeat>>;
	let analysisFailures: Awaited<ReturnType<typeof readAnalysisFailures>>;
	try {
		organisations = await readOrganisations(db, now);
		heartbeat = await readHeartbeat(db, now);
		analysisFailures = await readAnalysisFailures(db);
	} catch (error) {
		log.error('health', `The database cannot be reached: ${reasonOf(error)}`);
		return unhealthy(['The database cannot be reached.']);
	}

	const reasons: string[] = [];
	// The worker notes its heartbeat whether or not there is anything to plan,
	// but an installation with nothing to collect may do without the worker.
	const { notedAt } = heartbeat;
	if (notedAt ? !heartbeat.fresh : organisations.length > 0) {
		const limit = countOf(heartbeatLimit / 60_000, 'minute');
		log.warn(
			'health',
			notedAt
				? `The worker last began to plan at ${heartbeatTime(notedAt)}, more than ${limit} ago.`
				: 'The worker has never begun to plan, while the installation has a schedule.'
		);
		reasons.push(`The worker has done nothing for ${limit}.`);
	}

	let missing = 0;
	let failing = 0;
	for (const org of organisations) {
		const day = dueDay(org, now);
		const latest = org.latestRun;
		if (day && !(latest && latest.day >= day)) {
			missing++;
			log.warn(
				'health',
				`The scheduled run of ${org.slug} for ${day}, due at ${org.timeOfDay.slice(0, 5)} in ${org.timeZone}, is missing.`
			);
		}
		if (latest && latest.failed > 0 && latest.failed * 100 >= threshold * latest.calls) {
			failing++;
			const stillTried =
				latest.stillTried > 0
					? `, counting ${latest.stillTried} still being tried ${countOf(stillTriedLimit / 3_600_000, 'hour')} after the run started`
					: '';
			log.warn(
				'health',
				`${latest.failed} of ${latest.calls} calls (${percent(latest.failed / latest.calls)}) failed in the latest scheduled run of ${org.slug}, for ${latest.day}${stillTried}.`
			);
		}
	}

	if (missing > 0)
		reasons.push(`The day’s scheduled run is missing for ${countOf(missing, 'organisation')}.`);
	if (failing > 0) {
		reasons.push(
			`${threshold}% or more of the calls failed in the latest scheduled run of ${countOf(failing, 'organisation')}.`
		);
	}
	const analysisFailing = analysisFailures.filter(
		({ failingSince }) => now.getTime() - failingSince.getTime() >= analysisFailingLimit
	);
	for (const { slug, timeZone, failingSince, error } of analysisFailing) {
		log.warn(
			'health',
			`The analysis of the answers for ${slug} has failed since ${timeIn(timeZone, failingSince)} (${timeZone}): ${error}`
		);
	}
	if (analysisFailing.length > 0) reasons.push('The analysis has failed for an hour.');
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
 * there are and how many failed by the time given, of which how many are
 * still being tried.
 */
async function readOrganisations(db: Database, now: Date) {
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
	// A call that has failed at least once, and waits for another attempt or
	// is being tried again; not one that waits for its first attempt, or is
	// making it. One of a run that started long enough ago counts as failed.
	const stillTried = and(
		or(
			and(eq(call.status, 'waiting'), gt(call.attempts, 0)),
			and(eq(call.status, 'running'), gt(call.attempts, 1))
		),
		lte(run.startedAt, new Date(now.getTime() - stillTriedLimit))
	);
	const latestRuns = await db
		.selectDistinctOn([run.organisationId], {
			organisationId: run.organisationId,
			day: run.day,
			calls: count(call.id),
			failed:
				sql<number>`count(${call.id}) filter (where ${or(eq(call.status, 'failed'), stillTried)})`.mapWith(
					Number
				),
			stillTried: sql<number>`count(${call.id}) filter (where ${stillTried})`.mapWith(Number)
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

/**
 * Since when the analysis of each organisation's answers has been failing,
 * where it is, with its latest error, and the organisation's slug and time
 * zone, for the log.
 */
function readAnalysisFailures(db: Database) {
	return db
		.select({
			slug: organisation.slug,
			timeZone: organisation.timeZone,
			failingSince: analysisFailure.failingSince,
			error: analysisFailure.error
		})
		.from(analysisFailure)
		.innerJoin(organisation, eq(organisation.id, analysisFailure.organisationId));
}

const unhealthy = (reasons: string[]) => new Response(reasons.join('\n'), { status: 503 });

const percent = (share: number) =>
	share.toLocaleString('en-GB', { style: 'percent', maximumFractionDigits: 1 });

import {
	and,
	asc,
	desc,
	eq,
	gt,
	gte,
	inArray,
	or,
	sql,
	type AnyColumn,
	type SQL
} from 'drizzle-orm';
import { dayIn } from './clock.ts';
import type { Executor } from './db/index.ts';
import { analysisFailure, answer, call, organisation, question, run } from './db/schema.ts';
import { providerName } from '../../worker/providers.ts';
import { readRunByHand, startRunByHand, type StartedRun, type ToAsk } from '../../worker/runs.ts';
import type { Services } from '../../worker/services.ts';
import { awaitingAnalysis } from './hits.ts';

// How an organisation's collection is going: its runs, the calls still being
// tried and those that failed in them, the analysis, and the month's use per
// provider. The `status` command prints it, and Status shows it, with what a
// run started by hand would ask.

/** A run, with when and how it started, its status, and how its calls went. */
export interface RunOutcome {
	id: string;
	startedAt: Date;
	trigger: (typeof run.trigger.enumValues)[number];
	status: (typeof run.status.enumValues)[number];
	/** Its calls that gave an answer. */
	done: number;
	/** Its calls that failed after their last attempt. */
	failed: number;
	/** Its calls still waiting for an answer, a call being made among them. */
	waiting: number;
}

/** Which of an organisation's runs to read: the latest so many, or those started since an instant. */
export type WhichRuns = { latest: number } | { since: Date };

/** The organisation's runs, newest first, with how their calls went. */
export async function readRuns(
	db: Executor,
	organisationId: string,
	which: WhichRuns
): Promise<RunOutcome[]> {
	const callsThat = (...statuses: (typeof call.status.enumValues)[number][]) =>
		sql<number>`count(${call.id}) filter (where ${inArray(call.status, statuses)})::int`;
	const runs = db
		.select({
			id: run.id,
			startedAt: run.startedAt,
			trigger: run.trigger,
			status: run.status,
			done: callsThat('done'),
			failed: callsThat('failed'),
			waiting: callsThat('waiting', 'running')
		})
		.from(run)
		.leftJoin(call, eq(call.runId, run.id))
		.where(
			and(
				eq(run.organisationId, organisationId),
				'since' in which ? gte(run.startedAt, which.since) : undefined
			)
		)
		.groupBy(run.id)
		.orderBy(desc(run.startedAt))
		.$dynamic();
	return 'latest' in which ? runs.limit(which.latest) : runs;
}

/**
 * A call that failed: after its last attempt, or, while it is still being
 * tried, at every attempt so far.
 */
export interface FailedCall {
	/** When its run started. */
	startedAt: Date;
	/** The provider's name in the settings, such as `claude`. */
	provider: string;
	question: string;
	/** The attempts made, one being made among them. */
	attempts: number;
	/** The error of its latest attempt that failed. */
	lastError: string | null;
}

/**
 * How long after its run started a call is tried, at least, however late in
 * the day the run started: two hours. `/health` counts a call still being
 * tried after them as failed, since a provider that keeps failing has by
 * then been down for a while, though the call may be tried until midnight.
 */
export const triedAtLeast = 2 * 60 * 60_000;

/**
 * A call still being tried: one that has failed at least once, and waits for
 * another attempt or is making it; not one that waits for its first attempt,
 * or is making it. `/health` counts one as failed once `triedAtLeast` has
 * passed since its run started.
 */
export const stillBeingTried = or(
	and(eq(call.status, 'waiting'), gt(call.attempts, 0)),
	and(eq(call.status, 'running'), gt(call.attempts, 1))
)!;

/** The calls that failed in the runs, the newest run's first, then by provider and question. */
export function readFailedCalls(db: Executor, runIds: string[]): Promise<FailedCall[]> {
	return readCalls(db, runIds, eq(call.status, 'failed'));
}

/** The calls still being tried in the runs, the newest run's first, then by provider and question. */
export function readCallsStillTried(db: Executor, runIds: string[]): Promise<FailedCall[]> {
	return readCalls(db, runIds, stillBeingTried);
}

/** The calls of the runs that match, the newest run's first, then by provider and question. */
async function readCalls(db: Executor, runIds: string[], which: SQL): Promise<FailedCall[]> {
	if (runIds.length === 0) return [];
	return db
		.select({
			startedAt: run.startedAt,
			provider: call.provider,
			question: question.text,
			attempts: call.attempts,
			lastError: call.lastError
		})
		.from(call)
		.innerJoin(run, eq(run.id, call.runId))
		.innerJoin(question, eq(question.id, call.questionId))
		.where(and(inArray(call.runId, runIds), which))
		.orderBy(desc(run.startedAt), asc(call.provider), asc(question.text));
}

/** How the analysis of an organisation's answers is going. */
export interface AnalysisState {
	/** How many of its answers await analysis. */
	awaiting: number;
	/** The analysis's latest error, while it keeps failing: while answers await it and its latest attempt failed. */
	failure?: { failedAt: Date; error: string };
}

/** How the analysis of the organisation's answers is going. */
export async function readAnalysis(db: Executor, organisationId: string): Promise<AnalysisState> {
	const [{ awaiting }] = await db
		.select({ awaiting: sql<number>`count(*)`.mapWith(Number) })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(and(eq(run.organisationId, organisationId), awaitingAnalysis()));
	if (awaiting === 0) return { awaiting };
	const [failure] = await db
		.select({ failedAt: analysisFailure.failedAt, error: analysisFailure.error })
		.from(analysisFailure)
		.where(eq(analysisFailure.organisationId, organisationId));
	return failure ? { awaiting, failure } : { awaiting };
}

/**
 * What a provider's calls used in a month, which is what the providers charge
 * for: every attempt's tokens and searches, also of those that failed.
 */
export interface ProviderUse {
	/** The provider's name in the settings, such as `claude`. */
	provider: string;
	calls: number;
	attempts: number;
	inputTokens: number;
	outputTokens: number;
	searches: number;
}

/**
 * What the calls of the organisation's runs in a month used, per provider,
 * in the order of their names. The month, `YYYY-MM`, is the organisation's,
 * as the days of its runs are.
 */
export async function readUse(
	db: Executor,
	organisationId: string,
	month: string
): Promise<ProviderUse[]> {
	const sum = (column: AnyColumn) => sql<number>`sum(${column})`.mapWith(Number);
	return db
		.select({
			provider: call.provider,
			calls: sql<number>`count(*)`.mapWith(Number),
			attempts: sum(call.attempts),
			inputTokens: sum(call.inputTokens),
			outputTokens: sum(call.outputTokens),
			searches: sum(call.searches)
		})
		.from(call)
		.innerJoin(run, eq(run.id, call.runId))
		.where(
			and(eq(run.organisationId, organisationId), sql`to_char(${run.day}, 'YYYY-MM') = ${month}`)
		)
		.groupBy(call.provider)
		.orderBy(call.provider);
}

/** The month, `YYYY-MM`, that an instant falls in, in a time zone. */
export function monthIn(timeZone: string, instant: Date): string {
	return dayIn(timeZone, instant).slice(0, 7);
}

/** How many days back Status shows the runs and the failed calls of. */
const statusDays = 14;

/** What Status shows of how an organisation's collection is going. */
export interface Status {
	/** The organisation's time zone, which the times are shown in. */
	timeZone: string;
	/** The runs of the last 14 days, newest first. */
	runs: RunOutcome[];
	/** The calls still being tried in those runs, each with the name its provider goes by, such as Claude. */
	callsStillTried: (FailedCall & { providerName: string })[];
	/** The calls that failed in those runs, each with the name its provider goes by. */
	failedCalls: (FailedCall & { providerName: string })[];
	analysis: AnalysisState;
	/** This month, `YYYY-MM`, in the organisation's time zone. */
	month: string;
	/** What the calls of this month's runs used, per provider, with the name it goes by. */
	use: (ProviderUse & { providerName: string })[];
	/** Whether a run is going, so that the page updates itself. */
	running: boolean;
	/** What a run started by hand now would ask, for **Start a run** to confirm, or to say why it can't start. */
	runByHand: ToAsk;
}

/** What Status shows of the organisation's collection, at an instant. */
export async function readStatus(
	db: Executor,
	{ organisationId, now }: { organisationId: string; now: Date }
): Promise<Status> {
	const [{ timeZone }] = await db
		.select({ timeZone: organisation.timeZone })
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	const since = new Date(now.getTime() - statusDays * 24 * 60 * 60_000);
	const runs = await readRuns(db, organisationId, { since });
	const runIds = runs.map((r) => r.id);
	const withName = (c: FailedCall) => ({ ...c, providerName: providerName(c.provider) });
	const month = monthIn(timeZone, now);
	const use = await readUse(db, organisationId, month);
	return {
		timeZone,
		runs,
		callsStillTried: (await readCallsStillTried(db, runIds)).map(withName),
		failedCalls: (await readFailedCalls(db, runIds)).map(withName),
		analysis: await readAnalysis(db, organisationId),
		month,
		use: use.map((u) => ({ ...u, providerName: providerName(u.provider) })),
		running: runs.some((r) => r.status === 'running'),
		runByHand: await readRunByHand(db, organisationId)
	};
}

/** What **Start a run** did: started a run, or none, since it would have made no calls. */
export type RunStart = { started: StartedRun } | { refused: ToAsk };

/**
 * Starts a run by hand for the organisation, as `run` does: puts every active
 * question to every provider switched on, once, by putting the run's calls on
 * the worker's queue, for the worker to make. Where there is no active
 * question, or no provider switched on, it starts none, and gives what the
 * run would have asked.
 */
export async function startRunFromStatus(
	services: Pick<Services, 'db' | 'boss' | 'clock'>,
	organisationId: string
): Promise<RunStart> {
	const { db } = services;
	const toAsk = await readRunByHand(db, organisationId);
	if (toAsk.questions === 0 || toAsk.providers === 0) return { refused: toAsk };
	const [{ timeZone }] = await db
		.select({ timeZone: organisation.timeZone })
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	return { started: await startRunByHand(services, { id: organisationId, timeZone }) };
}

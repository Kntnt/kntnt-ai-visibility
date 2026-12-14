import { and, arrayContains, eq, inArray, notExists, sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import { dayIn } from '#lib/server/clock.ts';
import type { Executor } from '#lib/server/db/index.ts';
import { call, providerSetting, question, run } from '#lib/server/db/schema.ts';
import { callQueue, type CallJob } from './queue.ts';
import type { Services } from './services.ts';
import { weekdayOf } from './settings/days.ts';

export type RunTrigger = (typeof run.trigger.enumValues)[number];

/** What a run was started with. */
export interface StartedRun {
	runId: string;
	calls: number;
	questions: number;
	providers: number;
}

/** The organisation a run is for. */
export interface RunOrganisation {
	id: string;
	timeZone: string;
}

/**
 * Starts a run by hand: a call of every active question to every provider
 * switched on.
 */
export async function startRunByHand(
	services: Pick<Services, 'db' | 'boss' | 'clock'>,
	organisation: RunOrganisation
): Promise<StartedRun> {
	const started = await startRun(services, organisation, 'hand', new Date(services.clock.now()));
	// A day may have any number of runs by hand.
	return started!;
}

/**
 * Starts the organisation's scheduled run for the day that the instant falls
 * on in its time zone: a call of every active question whose days include the
 * day to every provider switched on. Undefined if the organisation has had it
 * already, since the database holds at most one scheduled run per
 * organisation and day.
 */
export function startScheduledRun(
	services: Pick<Services, 'db' | 'boss'>,
	organisation: RunOrganisation,
	at: Date
): Promise<StartedRun | undefined> {
	return startRun(services, organisation, 'schedule', at);
}

/**
 * Starts a run for the organisation: a call of every active question to every
 * provider switched on, or for a scheduled run, of every active question whose
 * days include the run's day. Each call is put in its provider's queue for the
 * worker, all in one transaction, so that a run is never half made. The run
 * belongs to the day it starts on in the organisation's time zone, and is
 * complete at once if it has no calls.
 */
async function startRun(
	{ db, boss }: Pick<Services, 'db' | 'boss'>,
	organisation: RunOrganisation,
	trigger: RunTrigger,
	now: Date
): Promise<StartedRun | undefined> {
	const day = dayIn(organisation.timeZone, now);
	return db.transaction(async (tx) => {
		const [started] = await tx
			.insert(run)
			.values({
				organisationId: organisation.id,
				day,
				trigger,
				startedAt: now,
				status: 'running'
			})
			.onConflictDoNothing()
			.returning({ id: run.id });
		if (!started) return undefined;
		const runId = started.id;

		// A scheduled run asks the questions whose days include its day.
		const questions = await tx
			.select({ id: question.id, text: question.text })
			.from(question)
			.where(
				and(
					eq(question.organisationId, organisation.id),
					eq(question.status, 'active'),
					trigger === 'schedule' ? arrayContains(question.days, [weekdayOf(day)]) : undefined
				)
			);
		const providers = await tx
			.select({ name: providerSetting.provider })
			.from(providerSetting)
			.where(
				and(
					eq(providerSetting.organisationId, organisation.id),
					eq(providerSetting.switchedOn, true)
				)
			);

		const calls = providers.flatMap((p) =>
			questions.map((q) => ({
				runId,
				questionId: q.id,
				questionText: q.text,
				provider: p.name,
				status: 'waiting' as const,
				attempts: 0,
				inputTokens: 0,
				outputTokens: 0,
				searches: 0
			}))
		);
		if (calls.length > 0) {
			const made = await tx
				.insert(call)
				.values(calls)
				.returning({ id: call.id, provider: call.provider });
			for (const p of providers) {
				const jobs = made
					.filter((c) => c.provider === p.name)
					.map((c) => ({ data: { callId: c.id, attempt: 1 } satisfies CallJob, startAfter: now }));
				await boss.insert(callQueue(p.name), jobs, { db: fromDrizzle(tx, sql) });
			}
		}
		await completeIfDone(tx, runId);

		return { runId, calls: calls.length, questions: questions.length, providers: providers.length };
	});
}

/**
 * Marks the run complete if none of its calls is waiting or running. Whoever
 * changes the status of a call calls this after, in the same transaction,
 * having locked the run with `lockRun` first.
 */
export async function completeIfDone(tx: Executor, runId: string): Promise<void> {
	await tx
		.update(run)
		.set({ status: 'complete' })
		.where(
			and(
				eq(run.id, runId),
				notExists(
					tx
						.select({ id: call.id })
						.from(call)
						.where(and(eq(call.runId, runId), inArray(call.status, ['waiting', 'running'])))
				)
			)
		);
}

/**
 * Locks the run until the transaction ends. Calls of the same run that end at
 * the same time then take turns, so that the last of them sees all the others
 * ended and marks the run complete.
 */
export async function lockRun(tx: Executor, runId: string): Promise<void> {
	await tx.select({ id: run.id }).from(run).where(eq(run.id, runId)).for('update');
}

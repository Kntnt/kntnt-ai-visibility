import { and, eq, lte, not, sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import { recordChanges } from '#lib/server/change-records.ts';
import { timeIn } from '#lib/server/clock.ts';
import { reasonOf, type Executor } from '#lib/server/db/index.ts';
import { answer, call, organisation, providerSetting, run } from '#lib/server/db/schema.ts';
import { triedAtLeast } from '#lib/server/status.ts';
import { count } from '#lib/server/words.ts';
import { startAnalysis } from './analysis.ts';
import { keyForCall, storedColumns, storedKeyOf } from './keys.ts';
import type { Answer, AskOptions, Failure, Outcome, Provider, Usage } from './providers.ts';
import { callQueue, noteQueue, type CallJob, type NoteJob } from './queue.ts';
import { completeIfDone, lockRun } from './runs.ts';
import type { Services } from './services.ts';
import type { ProviderSettings } from './settings/settings.ts';

type Call = typeof call.$inferSelect;

/** The pause before the first retry. Each pause after it is twice the one before, up to the longest. */
const firstPause = 8 * 60_000;

/** The longest pause between two attempts of a call, so that a call is made soon after its provider is back. */
const longestPause = 60 * 60_000;

/** The pause before the next attempt of a call, after its attempts so far, each of which failed. */
const pauseAfter = (attempts: number) => Math.min(firstPause * 2 ** (attempts - 1), longestPause);

/**
 * The call's deadline, by which its next attempt must start for it to be
 * tried again: the later of midnight at the end of its run's day, in the
 * organisation's time zone, and `triedAtLeast`, two hours, after the run
 * started. So a provider that is down for a few hours costs no answers once
 * it is back that day, a run late in the evening is still tried for two
 * hours, and the day becomes complete soon after midnight. To be selected
 * with the call's run and organisation joined.
 */
const deadlineOfCall = sql<Date>`greatest(
	(${run.day} + 1)::timestamp at time zone ${organisation.timeZone},
	${run.startedAt} + make_interval(secs => ${triedAtLeast / 1000})
)`.mapWith(run.startedAt);

/**
 * How long an attempt may take before it is given up: ten minutes, within the
 * fifteen that pg-boss gives a job before it takes it to have stalled.
 */
export const attemptTimeout = 10 * 60_000;

/**
 * How long after its attempt started a call still running is taken to have
 * been left so, with nobody to end the attempt, as by a worker that crashed:
 * the time an attempt may take, and five minutes more to record what it gave.
 */
const leftRunningAfter = attemptTimeout + 5 * 60_000;

/** Why an attempt that was cut short failed. */
const cutShort = 'The attempt was cut short, as when the worker stops.';

/**
 * Makes an attempt of a call, as the job for it in its provider's queue: puts
 * its question to its provider, in the text the call was made with, which a
 * correction since leaves as it was, and with the organisation's settings for
 * the provider as they are now, and records what comes back. Only the job of the
 * call's next attempt makes it, so that a job that pg-boss runs again, or one
 * of an attempt made already, asks nothing. Every attempt ends with the call
 * done, waiting for a retry, or failed: if the worker cannot record that, the
 * planner does it later (`endAttemptsLeftRunning`).
 */
export async function makeCall(services: Services, job: CallJob, signal: AbortSignal) {
	const { db, clock } = services;

	const [claimed] = await db
		.update(call)
		.set({ status: 'running', attempts: job.attempt, startedAt: new Date(clock.now()) })
		.where(
			and(eq(call.id, job.callId), eq(call.status, 'waiting'), eq(call.attempts, job.attempt - 1))
		)
		.returning();
	if (!claimed) return;

	try {
		await makeAttempt(services, claimed, signal);
	} catch (error) {
		// What the attempt gave could not be recorded, as when the database
		// refuses the answer: the attempt failed, and may go better later.
		const failure = {
			error: `The attempt could not be recorded: ${reasonOf(error)}`,
			retryable: true
		};
		await afterFailure(services, claimed, failure, new Date(clock.now()));
	}
}

/**
 * Ends the attempts that were left running with nobody to end them, as by a
 * worker that crashed: each is a failure worth retrying. The planner does
 * this each time it plans.
 */
export async function endAttemptsLeftRunning(services: Services): Promise<void> {
	const now = new Date(services.clock.now());
	const leftRunning = await services.db
		.select()
		.from(call)
		.where(
			and(
				eq(call.status, 'running'),
				lte(call.startedAt, new Date(now.getTime() - leftRunningAfter))
			)
		);
	for (const made of leftRunning) {
		await afterFailure(services, made, { error: cutShort, retryable: true }, now);
	}
}

/** Why a call failed that lost its job from its provider's queue, once its deadline had passed. */
const lostFromQueue = 'The call was lost from the queue and not made.';

/**
 * Whether the call has a job in its provider's queue that will make its next
 * attempt: one waiting to start, waiting to be run again, or being worked.
 * It reads pg-boss's own table, `pgboss.job`, which holds the jobs of every
 * queue by the queue's name, with what each carries as JSON, so that the
 * calls and their jobs are read in one query, of one moment.
 */
const hasJob = sql`exists (
	select from pgboss.job
	where job.name = ${callQueue('')} || ${call.provider}
		and job.state in ('created', 'retry', 'active')
		and job.data @> jsonb_build_object('callId', ${call.id}, 'attempt', ${call.attempts} + 1)
)`;

/**
 * Finds each call of a run not yet ended that is waiting and has no job in
 * its provider's queue, as when the job used up its retries there, so that
 * no call can keep its run from ending. While the call's deadline is ahead,
 * it sends the call a new job, to start at once; once the deadline is past,
 * it fails the call, and the run then ends as any run does. The planner does
 * this each time it plans.
 */
export async function mendCallsWithoutJobs(services: Services): Promise<void> {
	const { db, boss, clock } = services;
	const now = new Date(clock.now());
	const withoutJobs = await db
		.select({ waiting: call, deadline: deadlineOfCall })
		.from(call)
		.innerJoin(run, eq(run.id, call.runId))
		.innerJoin(organisation, eq(organisation.id, run.organisationId))
		.where(and(eq(run.status, 'running'), eq(call.status, 'waiting'), not(hasJob)));
	for (const { waiting, deadline } of withoutJobs) {
		if (now < deadline) {
			// A job that comes too late, as after an attempt made meanwhile, asks nothing.
			const job: CallJob = { callId: waiting.id, attempt: waiting.attempts + 1 };
			await boss.send(callQueue(waiting.provider), job, { startAfter: now });
		} else {
			await failLost(services, waiting, now);
		}
	}
}

/**
 * Fails a waiting call that lost its job from its queue, unless it has been
 * made meanwhile, and logs it.
 */
async function failLost({ db, log }: Services, waiting: Call, now: Date) {
	const about = await db.transaction(async (tx) => {
		await lockRun(tx, waiting.runId);
		const [failed] = await tx
			.update(call)
			.set({ status: 'failed', endedAt: now, lastError: lostFromQueue })
			.where(
				and(
					eq(call.id, waiting.id),
					eq(call.status, 'waiting'),
					eq(call.attempts, waiting.attempts)
				)
			)
			.returning({ id: call.id });
		if (!failed) return undefined;
		await completeIfDone(tx, waiting.runId);
		return readAbout(tx, waiting.id);
	});
	if (about) {
		log.error(
			'calls',
			`${theCall(waiting, about)} failed after ${count(waiting.attempts, 'attempt')}, and will not be tried again: ${lostFromQueue}`
		);
	}
}

/** Makes the attempt that the call was claimed for, and records what it gave. */
async function makeAttempt(services: Services, claimed: Call, signal: AbortSignal) {
	const { db, clock, providers } = services;
	const [asked] = await db
		.select({
			question: call.questionText,
			organisationId: run.organisationId,
			organisation: organisation.slug,
			settings: {
				provider: providerSetting.provider,
				switchedOn: providerSetting.switchedOn,
				model: providerSetting.model,
				effort: providerSetting.effort,
				webSearch: providerSetting.webSearch,
				country: providerSetting.country,
				longestAnswer: providerSetting.longestAnswer
			} satisfies Record<keyof ProviderSettings, unknown>,
			key: storedColumns
		})
		.from(call)
		.innerJoin(run, eq(run.id, call.runId))
		.innerJoin(organisation, eq(organisation.id, run.organisationId))
		.innerJoin(
			providerSetting,
			and(
				eq(providerSetting.organisationId, run.organisationId),
				eq(providerSetting.provider, call.provider)
			)
		)
		.where(eq(call.id, claimed.id));

	// The key is looked up now, so that a key saved in Settings since the
	// worker started is used.
	const key = keyForCall(services.keys, claimed.provider, storedKeyOf(asked.key));
	const askedAt = new Date(clock.now());
	const outcome = key.ok
		? await attempt(
				providers[claimed.provider],
				asked.question,
				asked.settings,
				key.apiKey,
				signal,
				services.attemptTimeout
			)
		: { ok: false as const, failure: key.failure };
	const endedAt = new Date(clock.now());

	if (outcome.ok) {
		const stored = await storeAnswer(services, claimed, asked, outcome.answer, askedAt, endedAt);
		// Only once the answer is committed. The call is done whatever the analysis does.
		if (stored) await startAnalysis(services);
	} else {
		await afterFailure(services, claimed, outcome.failure, endedAt);
	}
}

/**
 * Makes one attempt of a call: asks the provider, and judges what it gives the
 * same way for every provider. An attempt that takes too long or is cut short,
 * as by the worker stopping, or an answer with no text, is a failure worth
 * retrying. A refusal is an answer, since it is what the provider answered,
 * even when it comes with no text.
 */
async function attempt(
	provider: Provider | undefined,
	text: string,
	settings: ProviderSettings,
	apiKey: string | undefined,
	signal: AbortSignal,
	timeout: number
): Promise<Outcome> {
	const timedOut = AbortSignal.timeout(timeout);
	const outcome = await ask(provider, text, settings, {
		signal: AbortSignal.any([signal, timedOut]),
		apiKey
	});
	if (!outcome.ok && signal.aborted) {
		return { ok: false, failure: { error: cutShort, retryable: true } };
	}
	if (!outcome.ok && timedOut.aborted) {
		return {
			ok: false,
			failure: { error: 'The provider gave no answer in time.', retryable: true }
		};
	}
	if (
		outcome.ok &&
		outcome.answer.text.trim() === '' &&
		outcome.answer.finishReason !== 'content-filter'
	) {
		return {
			ok: false,
			failure: {
				error: 'The provider gave an answer with no text.',
				retryable: true,
				usage: outcome.answer.usage
			}
		};
	}
	return outcome;
}

/**
 * Asks the provider, and turns anything it throws, which an adapter is not
 * meant to do, into a failure that a later attempt may mend.
 */
async function ask(
	provider: Provider | undefined,
	text: string,
	settings: ProviderSettings,
	options: AskOptions
): Promise<Outcome> {
	if (!provider) {
		return {
			ok: false,
			failure: { error: `There is no provider "${settings.provider}".`, retryable: false }
		};
	}
	try {
		return await provider.ask(text, settings, options);
	} catch (error) {
		return { ok: false, failure: { error: String(error), retryable: true } };
	}
}

/**
 * Stores the answer and marks the call done, in one transaction, with the
 * job that notes the model the provider reported. An answer that comes after
 * its attempt was ended, as left running, is not stored. Returns whether the
 * answer was stored.
 */
async function storeAnswer(
	{ db, boss }: Services,
	made: Call,
	{
		organisationId,
		organisation,
		settings
	}: { organisationId: string; organisation: string; settings: ProviderSettings },
	given: Answer,
	askedAt: Date,
	answeredAt: Date
): Promise<boolean> {
	return db.transaction(async (tx) => {
		await lockRun(tx, made.runId);
		const [done] = await tx
			.update(call)
			.set({ status: 'done', endedAt: answeredAt, ...usedAlso(given.usage) })
			.where(stillRunning(made))
			.returning({ id: call.id });
		if (!done) return false;
		await tx.insert(answer).values({
			callId: made.id,
			modelAskedFor: given.modelAskedFor,
			modelThatAnswered: given.modelThatAnswered,
			effort: settings.effort,
			webSearch: settings.webSearch,
			country: settings.country,
			longestAnswer: settings.longestAnswer,
			askedAt,
			answeredAt,
			text: given.text,
			sourceReferences: given.sourceReferences,
			finishReason: given.finishReason,
			rawFinishReason: given.rawFinishReason,
			...given.usage,
			rawResponses: given.rawResponses
		});
		const note: NoteJob = {
			organisationId,
			organisation,
			provider: made.provider,
			model: given.modelThatAnswered,
			answeredAt: answeredAt.toISOString()
		};
		await boss.send(noteQueue, note, { db: fromDrizzle(tx, sql) });
		await completeIfDone(tx, made.runId);
		return true;
	});
}

/**
 * Decides what becomes of a call whose attempt failed. A failure worth
 * retrying is tried again after a pause, while the next attempt can start
 * before the call's deadline: the first pause is eight minutes, and each one
 * after it twice the one before, but never more than an hour. Otherwise the
 * call is marked failed, with its error, and stores no answer. Either way
 * the failed attempt is logged, with whether it will be tried again. An
 * attempt that was ended already, as left running, is left as it is.
 */
async function afterFailure(
	{ db, boss, log }: Services,
	made: Call,
	failure: Failure,
	endedAt: Date
) {
	const pause = pauseAfter(made.attempts);
	const ended = await db.transaction(async (tx) => {
		await lockRun(tx, made.runId);
		const about = await readAbout(tx, made.id);
		const startAfter = new Date(endedAt.getTime() + pause);
		const retrying = failure.retryable && startAfter < about.deadline;
		const [ended] = await tx
			.update(call)
			.set({
				...(retrying ? { status: 'waiting' } : { status: 'failed', endedAt }),
				lastError: failure.error,
				...usedAlso(failure.usage)
			})
			.where(stillRunning(made))
			.returning({ id: call.id });
		if (!ended) return undefined;
		if (retrying) {
			const job: CallJob = { callId: made.id, attempt: made.attempts + 1 };
			await boss.send(callQueue(made.provider), job, { startAfter, db: fromDrizzle(tx, sql) });
		} else {
			await completeIfDone(tx, made.runId);
		}
		return { about, retrying };
	});
	if (!ended) return;
	const failed = `${theCall(made, ended.about)} failed at attempt ${made.attempts}`;
	if (ended.retrying) {
		log.warn(
			'calls',
			`${failed}, and will be tried again in ${count(pause / 60_000, 'minute')}: ${failure.error}`
		);
	} else {
		log.error('calls', `${failed}, and will not be tried again: ${failure.error}`);
	}
}

/** What the log says of a call beside its provider, and what decides when it gives up. */
interface AboutCall {
	question: string;
	/** The organisation's slug. */
	organisation: string;
	timeZone: string;
	runStartedAt: Date;
	/** The call's deadline, by which its next attempt must start for it to be tried again. */
	deadline: Date;
}

/** Reads what the log says of the call, and its deadline. */
async function readAbout(tx: Executor, callId: string): Promise<AboutCall> {
	const [about] = await tx
		.select({
			question: call.questionText,
			organisation: organisation.slug,
			timeZone: organisation.timeZone,
			runStartedAt: run.startedAt,
			deadline: deadlineOfCall
		})
		.from(call)
		.innerJoin(run, eq(run.id, call.runId))
		.innerJoin(organisation, eq(organisation.id, run.organisationId))
		.where(eq(call.id, callId));
	return about;
}

/**
 * The call, as the log names it: its question, its provider, its
 * organisation, and its run, by when the run started in the organisation's
 * time zone, as Status and `status` show it.
 */
function theCall({ provider }: Pick<Call, 'provider'>, about: AboutCall): string {
	const started = timeIn(about.timeZone, about.runStartedAt);
	return `The call of "${about.question}" to ${provider} for ${about.organisation}, in the run started at ${started} (${about.timeZone}),`;
}

/**
 * The call's use of tokens and searches, over all its attempts, with what one
 * more used, if it reported anything.
 */
function usedAlso(usage: Usage | undefined) {
	if (!usage) return {};
	return {
		inputTokens: sql`${call.inputTokens} + ${usage.inputTokens}`,
		outputTokens: sql`${call.outputTokens} + ${usage.outputTokens}`,
		searches: sql`${call.searches} + ${usage.searches}`
	};
}

/** The call, as long as the attempt it was claimed for is still running. */
const stillRunning = (made: Call) =>
	and(eq(call.id, made.id), eq(call.status, 'running'), eq(call.attempts, made.attempts));

/**
 * Keeps the model the provider reported for an answer, and writes a change
 * record, dated when the answer came, when it differs from the one the
 * provider reported before, so that a provider that quietly replaces a model
 * is noticed: the job of the note queue that the call sent with its answer.
 * The model is kept with the provider settings, so the note waits for an
 * import that is replacing them; the call does not. A note that cannot be
 * made is logged; the provider's next answer makes it.
 */
export async function noteReportedModel(
	{ db, log }: Services,
	{ organisationId, organisation, provider, model, answeredAt }: NoteJob
) {
	const which = and(
		eq(providerSetting.organisationId, organisationId),
		eq(providerSetting.provider, provider)
	);
	try {
		await db.transaction(async (tx) => {
			const [setting] = await tx
				.select({ reportedModel: providerSetting.reportedModel })
				.from(providerSetting)
				.where(which)
				.for('update');
			if (setting.reportedModel === model) return;

			await tx.update(providerSetting).set({ reportedModel: model }).where(which);
			if (setting.reportedModel !== null) {
				await recordChanges(
					tx,
					{ organisationId, recordedAt: new Date(answeredAt), madeBy: { by: 'provider' } },
					[
						{
							kind: 'model',
							change: 'reported',
							item: { provider },
							before: setting.reportedModel,
							after: model
						}
					]
				);
			}
		});
	} catch (error) {
		log.warn(
			'notes',
			`The model that ${provider} reported for ${organisation} could not be noted: ${reasonOf(error)}`
		);
	}
}

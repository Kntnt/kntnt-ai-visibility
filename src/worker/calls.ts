import { and, eq, inArray, sql } from 'drizzle-orm';
import { fromDrizzle } from 'pg-boss';
import {
	answer,
	call,
	changeRecord,
	organisation,
	providerSetting,
	question,
	run
} from '#lib/server/db/schema.ts';
import type { Answer, Failure, Outcome, Provider } from './providers.ts';
import { callQueue, type CallJob } from './queue.ts';
import { completeIfDone, lockRun } from './runs.ts';
import type { Services } from './services.ts';
import type { ProviderSettings } from './settings/settings.ts';
import type { Executor } from './settings/store.ts';

type Call = typeof call.$inferSelect;

/** The most attempts a call gets before it fails for good. */
const mostAttempts = 5;

/** The pause before the first retry. Each pause after it is twice the one before. */
const firstPause = 8 * 60_000;

/**
 * How long an attempt may take before it is given up: ten minutes, within the
 * fifteen that pg-boss gives a job before it takes it to have stalled.
 */
export const attemptTimeout = 10 * 60_000;

/**
 * Makes a call, as the job for it in its provider's queue: puts its question
 * to its provider, with the organisation's settings for the provider as they
 * are now, and stores what comes back. A call already done or failed is left
 * alone, so that a job run twice asks only once.
 */
export async function makeCall(services: Services, callId: string, signal: AbortSignal) {
	const { db, clock, providers } = services;

	// A call still running was cut short, such as by a worker that stopped in
	// the middle of it, and pg-boss runs its job again.
	const [claimed] = await db
		.update(call)
		.set({
			status: 'running',
			attempts: sql`${call.attempts} + 1`,
			startedAt: new Date(clock.now())
		})
		.where(and(eq(call.id, callId), inArray(call.status, ['waiting', 'running'])))
		.returning();
	if (!claimed) return;

	const [asked] = await db
		.select({
			question: question.text,
			organisationId: run.organisationId,
			organisationSlug: organisation.slug,
			settings: {
				provider: providerSetting.provider,
				switchedOn: providerSetting.switchedOn,
				model: providerSetting.model,
				effort: providerSetting.effort,
				webSearch: providerSetting.webSearch,
				location: providerSetting.location,
				longestAnswer: providerSetting.longestAnswer
			} satisfies Record<keyof ProviderSettings, unknown>
		})
		.from(call)
		.innerJoin(question, eq(question.id, call.questionId))
		.innerJoin(run, eq(run.id, call.runId))
		.innerJoin(organisation, eq(organisation.id, run.organisationId))
		.innerJoin(
			providerSetting,
			and(
				eq(providerSetting.organisationId, run.organisationId),
				eq(providerSetting.provider, call.provider)
			)
		)
		.where(eq(call.id, callId));

	const askedAt = new Date(clock.now());
	const outcome = await attempt(
		providers[claimed.provider],
		asked.question,
		asked.settings,
		signal,
		services.attemptTimeout
	);
	const endedAt = new Date(clock.now());

	// An attempt cut short by the worker stopping, or by pg-boss taking the job
	// to have stalled, is left running: pg-boss has failed the job already, and
	// runs it again.
	if (!outcome.ok && signal.aborted) return;

	if (outcome.ok) {
		await storeAnswer(services, claimed, asked, outcome.answer, askedAt, endedAt);
	} else {
		await afterFailure(services, claimed, asked, outcome.failure, endedAt);
	}
}

/**
 * Makes one attempt of a call: asks the provider, and judges what it gives the
 * same way for every provider. An attempt that takes too long, or an answer
 * with no text, is a failure worth retrying. A refusal is an answer, since it
 * is what the provider answered, even when it comes with no text.
 */
async function attempt(
	provider: Provider | undefined,
	text: string,
	settings: ProviderSettings,
	signal: AbortSignal,
	timeout: number
): Promise<Outcome> {
	const timedOut = AbortSignal.timeout(timeout);
	const outcome = await ask(provider, text, settings, AbortSignal.any([signal, timedOut]));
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
			failure: { error: 'The provider gave an answer with no text.', retryable: true }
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
	signal: AbortSignal
): Promise<Outcome> {
	if (!provider) {
		return {
			ok: false,
			failure: { error: `There is no provider "${settings.provider}".`, retryable: false }
		};
	}
	try {
		return await provider.ask(text, settings, { signal });
	} catch (error) {
		return { ok: false, failure: { error: String(error), retryable: true } };
	}
}

/**
 * Stores the answer and marks the call done, in one transaction. Notes a
 * change of the model the provider reports with a change record.
 */
async function storeAnswer(
	{ db }: Services,
	made: Call,
	{ organisationId, settings }: { organisationId: string; settings: ProviderSettings },
	given: Answer,
	askedAt: Date,
	answeredAt: Date
) {
	await db.transaction(async (tx) => {
		await lockRun(tx, made.runId);
		await tx.insert(answer).values({
			callId: made.id,
			modelAskedFor: given.modelAskedFor,
			modelThatAnswered: given.modelThatAnswered,
			effort: settings.effort,
			webSearch: settings.webSearch,
			location: settings.location,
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
		await tx
			.update(call)
			.set({ status: 'done', endedAt: answeredAt, ...given.usage })
			.where(eq(call.id, made.id));
		await noteReportedModel(tx, organisationId, made.provider, given.modelThatAnswered, answeredAt);
		await completeIfDone(tx, made.runId);
	});
}

/**
 * Decides what becomes of a call whose attempt failed. A failure worth
 * retrying is tried again after a pause, up to five attempts in all: the
 * first pause is eight minutes and each one after it twice the one before, so
 * that the last attempt comes two hours after the first. Otherwise the call is
 * marked failed, with its error, and stores no answer.
 */
async function afterFailure(
	{ db, boss, log }: Services,
	made: Call,
	{ question, organisationSlug }: { question: string; organisationSlug: string },
	failure: Failure,
	endedAt: Date
) {
	const retried = await db.transaction(async (tx) => {
		await lockRun(tx, made.runId);
		if (failure.retryable && made.attempts < mostAttempts) {
			const startAfter = new Date(endedAt.getTime() + firstPause * 2 ** (made.attempts - 1));
			await tx
				.update(call)
				.set({ status: 'waiting', lastError: failure.error })
				.where(eq(call.id, made.id));
			await boss.send(callQueue(made.provider), { callId: made.id } satisfies CallJob, {
				startAfter,
				db: fromDrizzle(tx, sql)
			});
			return true;
		}
		await tx
			.update(call)
			.set({ status: 'failed', lastError: failure.error, endedAt })
			.where(eq(call.id, made.id));
		await completeIfDone(tx, made.runId);
		return false;
	});
	if (!retried) {
		const attempts = `${made.attempts} attempt${made.attempts === 1 ? '' : 's'}`;
		log(
			`The call of "${question}" to ${made.provider} for ${organisationSlug} failed after ${attempts}: ${failure.error}`
		);
	}
}

/**
 * Keeps the model the provider reported, and writes a change record when it
 * differs from the one the provider reported before, so that a provider that
 * quietly replaces a model is noticed.
 */
async function noteReportedModel(
	tx: Executor,
	organisationId: string,
	provider: string,
	model: string,
	at: Date
) {
	const which = and(
		eq(providerSetting.organisationId, organisationId),
		eq(providerSetting.provider, provider)
	);
	const [setting] = await tx
		.select({ reportedModel: providerSetting.reportedModel })
		.from(providerSetting)
		.where(which)
		.for('update');
	if (setting.reportedModel === model) return;

	await tx.update(providerSetting).set({ reportedModel: model }).where(which);
	if (setting.reportedModel !== null) {
		await tx.insert(changeRecord).values({
			organisationId,
			recordedAt: at,
			kind: 'model',
			description: `Provider ${provider}: the model that answers changed from ${setting.reportedModel} to ${model}.`
		});
	}
}

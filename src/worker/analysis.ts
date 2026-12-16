// The worker's analysis: finds the hits in the answers awaiting analysis, in a
// job of its own that the calls never wait for.
import { and, asc, eq } from 'drizzle-orm';
import { reasonOf } from '#lib/server/db/index.ts';
import { analysisFailure, answer, call, organisation, run } from '#lib/server/db/schema.ts';
import {
	analyseAnswers,
	analysisBatchSize,
	awaitingAnalysis,
	readAnalysisSettings,
	storedAnswer
} from '#lib/server/hits.ts';
import { analysisQueue } from './queue.ts';
import type { Services } from './services.ts';

/**
 * Starts the analysis by sending its job, unless one is waiting to start
 * already. It never throws, so that whoever starts it carries on whatever
 * happens: the planner starts it again within a minute.
 */
export async function startAnalysis({ boss, log }: Pick<Services, 'boss' | 'log'>): Promise<void> {
	try {
		await boss.send(analysisQueue);
	} catch (error) {
		log.warn('analysis', `The analysis could not be started: ${reasonOf(error)}`);
	}
}

/**
 * Analyses the answers that await analysis, as the analysis job: organisation
 * by organisation, the oldest first, in batches. When the analysis of an
 * organisation's answers fails, it is logged, its error is kept for `status`,
 * with since when it has been failing, for `/health`, and the rest of them
 * wait until the job runs next; the other organisations go on. It stops between batches when the signal is aborted.
 */
export async function analyseAwaitingAnswers(
	services: Services,
	signal: AbortSignal
): Promise<void> {
	const { db, log } = services;
	let organisations: { id: string; slug: string }[];
	try {
		organisations = await db
			.selectDistinct({ id: organisation.id, slug: organisation.slug })
			.from(answer)
			.innerJoin(call, eq(call.id, answer.callId))
			.innerJoin(run, eq(run.id, call.runId))
			.innerJoin(organisation, eq(organisation.id, run.organisationId))
			.where(awaitingAnalysis());
	} catch (error) {
		log.error('analysis', `The analysis failed: ${reasonOf(error)}`);
		return;
	}

	for (const org of organisations) {
		try {
			while (!signal.aborted && (await analyseBatch(services, org.id)) === analysisBatchSize);
		} catch (error) {
			const reason = reasonOf(error);
			log.error('analysis', `The analysis of the answers for ${org.slug} failed: ${reason}`);
			await keepFailure(services, org.id, reason);
		}
	}
}

/**
 * Analyses the oldest of the organisation's answers that await analysis, as
 * many as a batch holds, in one transaction, and returns how many there were.
 */
async function analyseBatch({ db }: Services, organisationId: string): Promise<number> {
	return db.transaction(async (tx) => {
		// The organisation's lock, the one the import takes, in the same mode, so
		// that no answer is analysed with settings that an import is replacing.
		// The mode still lets the rows that refer to the organisation be written,
		// such as a run that starts.
		await tx
			.select({ id: organisation.id })
			.from(organisation)
			.where(eq(organisation.id, organisationId))
			.for('no key update');
		const answers = await tx
			.select(storedAnswer)
			.from(answer)
			.innerJoin(call, eq(call.id, answer.callId))
			.innerJoin(run, eq(run.id, call.runId))
			.where(and(eq(run.organisationId, organisationId), awaitingAnalysis()))
			.orderBy(asc(answer.answeredAt), asc(answer.id))
			.limit(analysisBatchSize);
		await analyseAnswers(tx, answers, await readAnalysisSettings(tx, organisationId));
		// The analysis no longer fails.
		await tx.delete(analysisFailure).where(eq(analysisFailure.organisationId, organisationId));
		return answers.length;
	});
}

/**
 * Keeps the latest error of the organisation's analysis, for `status` to
 * show, beside since when the analysis has been failing, which the first
 * failure after a batch that succeeded sets, for `/health`.
 */
async function keepFailure({ db, clock }: Services, organisationId: string, error: string) {
	const failedAt = new Date(clock.now());
	try {
		await db
			.insert(analysisFailure)
			.values({ organisationId, failedAt, error, failingSince: failedAt })
			.onConflictDoUpdate({ target: analysisFailure.organisationId, set: { failedAt, error } });
	} catch {
		// The error is logged already. That it cannot be kept either, as when the
		// database cannot be reached, needs no line of its own.
	}
}

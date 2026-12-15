// The hits stored for the answers: how the hits the analysis finds are written,
// with the settings they are found by, and which answers' hits are current.
import { asc, count, countDistinct, eq, inArray, not, sql, type SQL } from 'drizzle-orm';
import {
	analyse,
	rulesVersion,
	type AnalysedAnswer,
	type AnalysisSettings
} from '#lib/analysis/index.ts';
import type { Executor } from './db/index.ts';
import {
	analysisFailure,
	analysisRecord,
	answer,
	call,
	domain,
	hit,
	organisation,
	run,
	trackedBrand
} from './db/schema.ts';
import { noteDaysOf } from './noted-days.ts';

/**
 * How many answers are analysed together: loaded, analysed and written at
 * once. A few hundred keep each step short without one statement per answer.
 */
export const analysisBatchSize = 200;

/** An answer as the analysis needs it. */
export interface StoredAnswer extends AnalysedAnswer {
	id: string;
}

/** The columns of the table `answer` that make a `StoredAnswer`, to select. */
export const storedAnswer = {
	id: answer.id,
	text: answer.text,
	sourceReferences: answer.sourceReferences
};

/**
 * Whether an answer's hits were worked out with the current version of the
 * rules: a condition on the table `answer` in a query.
 */
export function analysisIsCurrent(): SQL {
	return sql`exists (select from ${analysisRecord} where ${analysisRecord.answerId} = ${answer.id} and ${analysisRecord.rulesVersion} = ${rulesVersion})`;
}

/**
 * Whether an answer awaits analysis, having no analysis record, or one of
 * another version of the rules: a condition on the table `answer` in a query.
 */
export function awaitingAnalysis(): SQL {
	return not(analysisIsCurrent());
}

/** The settings that the analysis of the organisation's answers goes by, as the database holds them. */
export async function readAnalysisSettings(
	db: Executor,
	organisationId: string
): Promise<AnalysisSettings> {
	const [{ endings }] = await db
		.select({ endings: organisation.endings })
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	const brands = await db
		.select({ id: trackedBrand.id, nameVariants: trackedBrand.nameVariants })
		.from(trackedBrand)
		.where(eq(trackedBrand.organisationId, organisationId))
		.orderBy(asc(trackedBrand.name));
	const domains =
		brands.length === 0
			? []
			: await db
					.select({
						id: domain.id,
						trackedBrandId: domain.trackedBrandId,
						pattern: domain.pattern
					})
					.from(domain)
					.where(
						inArray(
							domain.trackedBrandId,
							brands.map((brand) => brand.id)
						)
					)
					.orderBy(asc(domain.name));
	return {
		trackedBrands: brands.map((brand) => ({
			...brand,
			domains: domains
				.filter((d) => d.trackedBrandId === brand.id)
				.map((d) => ({ id: d.id, pattern: d.pattern }))
		})),
		endings
	};
}

/**
 * Works out the hits of the answers, all of one organisation, by its settings,
 * and writes them: each answer's hits replace those it had, with a record of
 * the current version of the rules, and the answers' days are noted, for the
 * revisions. Call it in a transaction that holds the organisation's lock, the
 * one the import takes, so that the settings cannot change meanwhile. The
 * answers themselves are never touched.
 */
export async function analyseAnswers(
	tx: Executor,
	answers: StoredAnswer[],
	settings: AnalysisSettings
): Promise<void> {
	if (answers.length === 0) return;
	const answerIds = answers.map((a) => a.id);
	const hits = answers.flatMap((a) => {
		const { mentions, citations } = analyse(a, settings);
		return [
			...mentions.map((m) => ({
				answerId: a.id,
				kind: 'mention' as const,
				trackedBrandId: m.trackedBrandId,
				nameVariant: m.nameVariant
			})),
			...citations.map((c) => ({
				answerId: a.id,
				kind: 'citation' as const,
				trackedBrandId: c.trackedBrandId,
				domainId: c.domainId,
				address: c.address
			}))
		];
	});

	await tx.delete(hit).where(inArray(hit.answerId, answerIds));
	if (hits.length > 0) await tx.insert(hit).values(hits);
	await tx
		.insert(analysisRecord)
		.values(answerIds.map((answerId) => ({ answerId, rulesVersion })))
		.onConflictDoUpdate({ target: analysisRecord.answerId, set: { rulesVersion } });
	await noteDaysOf(tx, answerIds);
}

/**
 * Works out the hits of every answer of the organisation again, by its
 * settings as the database now holds them, a batch at a time, and gives how
 * many answers there are. The analysis of its answers then no longer fails,
 * so the error kept for `status` goes. Call it in a transaction that holds
 * the organisation's lock, as `analyseAnswers` says.
 */
export async function recalculateHits(tx: Executor, organisationId: string): Promise<number> {
	const ids = await tx
		.select({ id: answer.id })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(eq(run.organisationId, organisationId))
		.orderBy(asc(answer.id));
	const settings = await readAnalysisSettings(tx, organisationId);
	for (let i = 0; i < ids.length; i += analysisBatchSize) {
		const batch = ids.slice(i, i + analysisBatchSize).map((a) => a.id);
		const answers = await tx.select(storedAnswer).from(answer).where(inArray(answer.id, batch));
		await analyseAnswers(tx, answers, settings);
	}
	await tx.delete(analysisFailure).where(eq(analysisFailure.organisationId, organisationId));
	return ids.length;
}

/** How many answers hold a mention of a tracked brand, and how many a citation. */
export interface AnswersWithHits {
	mentioning: number;
	citing: number;
}

/**
 * How many of the organisation's answers hold a hit of each of its tracked
 * brands, as the hits stand, by the brand's id, which a rename keeps. A brand
 * with no hits is left out.
 */
export async function answersWithHits(
	db: Executor,
	organisationId: string
): Promise<Map<string, AnswersWithHits>> {
	const counted = await db
		.select({ id: trackedBrand.id, kind: hit.kind, answers: countDistinct(hit.answerId) })
		.from(hit)
		.innerJoin(trackedBrand, eq(trackedBrand.id, hit.trackedBrandId))
		.where(eq(trackedBrand.organisationId, organisationId))
		.groupBy(trackedBrand.id, hit.kind);
	const byBrand = new Map<string, AnswersWithHits>();
	for (const { id, kind, answers } of counted) {
		const counts = byBrand.get(id) ?? { mentioning: 0, citing: 0 };
		if (kind === 'mention') counts.mentioning = answers;
		else counts.citing = answers;
		byBrand.set(id, counts);
	}
	return byBrand;
}

/** How many answers the organisation has, which `recalculateHits` would work through. */
export async function countAnswers(db: Executor, organisationId: string): Promise<number> {
	const [{ answers }] = await db
		.select({ answers: count() })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(eq(run.organisationId, organisationId));
	return answers;
}

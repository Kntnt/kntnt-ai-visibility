// The hits stored for the answers: how the analysis's findings are written,
// with the settings they are found by, and which answers' hits are current.
import { asc, eq, inArray, not, sql, type SQL } from 'drizzle-orm';
import {
	analyse,
	rulesVersion,
	type AnalysedAnswer,
	type AnalysisSettings
} from '#lib/analysis/index.ts';
import type { Executor } from './db/index.ts';
import { analysisRecord, answer, domain, hit, organisation, trackedCompany } from './db/schema.ts';

/** An answer as the analysis needs it. */
export interface StoredAnswer extends AnalysedAnswer {
	id: string;
}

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
	const companies = await db
		.select({ id: trackedCompany.id, nameVariants: trackedCompany.nameVariants })
		.from(trackedCompany)
		.where(eq(trackedCompany.organisationId, organisationId))
		.orderBy(asc(trackedCompany.name));
	const domains =
		companies.length === 0
			? []
			: await db
					.select({
						id: domain.id,
						trackedCompanyId: domain.trackedCompanyId,
						pattern: domain.pattern
					})
					.from(domain)
					.where(
						inArray(
							domain.trackedCompanyId,
							companies.map((c) => c.id)
						)
					)
					.orderBy(asc(domain.name));
	return {
		trackedCompanies: companies.map((c) => ({
			...c,
			domains: domains
				.filter((d) => d.trackedCompanyId === c.id)
				.map((d) => ({ id: d.id, pattern: d.pattern }))
		})),
		endings
	};
}

/**
 * Works out the hits of the answers, all of one organisation, by its settings,
 * and writes them: each answer's hits replace those it had, with a record of
 * the current version of the rules. Call it in a transaction that holds the
 * organisation's lock, the one the import takes, so that the settings cannot
 * change meanwhile. The answers themselves are never touched.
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
				trackedCompanyId: m.trackedCompanyId,
				nameVariant: m.nameVariant
			})),
			...citations.map((c) => ({
				answerId: a.id,
				kind: 'citation' as const,
				trackedCompanyId: c.trackedCompanyId,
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
}

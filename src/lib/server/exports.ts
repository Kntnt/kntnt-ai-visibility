// The exports: the files a user downloads from the Overview, and that the
// `export` command writes, as columns and rows for a writer to turn into a
// format. Their rows come from the metrics module, so that a file never
// disagrees with the Overview, and in pages, so that they are never all
// held at once.
import type { SourceReference } from '#lib/analysis/index.ts';
import type { ExportFile } from '#lib/exports.ts';
import type { Database } from './db/index.ts';
import { answersCounted, dailyCounts, type HitBehind, type MetricsRequest } from './metrics.ts';
import type { Cell, Column, Detail, Table } from './writers/table.ts';

/** What a file is asked for: what the metrics are, but the daily values, and which file. */
export interface ExportRequest extends Omit<MetricsRequest, 'daily'> {
	file: ExportFile;
}

/**
 * Gives the columns and the rows of the file for the organisation's answers
 * counted in the period under the filters, as the metrics count them.
 */
export async function exportFile(db: Database, request: ExportRequest): Promise<Table> {
	return request.file === 'answers' ? answersFile(db, request) : dailyCountsFile(db, request);
}

/**
 * The answers: a row of each answer counted, oldest first by day and time,
 * with its day and time, what it was asked with, how it ended, its question
 * as it is now and as it was asked, the question's group in each grouping,
 * its text and source references, and for each tracked brand, whether it
 * mentions it and whether it cites it, as 1 or 0. Its hits in detail, by
 * name variant, and by domain and address, are a column of detail.
 */
async function answersFile(db: Database, request: ExportRequest): Promise<Table> {
	const counted = await answersCounted(db, request);
	const questions = new Map(counted.questions.map((q) => [q.questionId, q]));
	const columns: Column[] = [
		{ heading: 'answer id', holds: 'text' },
		{ heading: 'day', holds: 'day' },
		{ heading: 'time', holds: 'time' },
		{ heading: 'provider', holds: 'text' },
		{ heading: 'model asked for', holds: 'text' },
		{ heading: 'model that answered', holds: 'text' },
		{ heading: 'effort', holds: 'text' },
		{ heading: 'web search', holds: 'number' },
		{ heading: 'country', holds: 'text' },
		{ heading: 'run started by', holds: 'text' },
		{ heading: 'ended', holds: 'text' },
		{ heading: 'question id', holds: 'text' },
		{ heading: 'question', holds: 'text' },
		{ heading: 'asked as', holds: 'text' },
		...counted.groupings.map((grouping): Column => ({ heading: grouping, holds: 'text' })),
		{ heading: 'text', holds: 'text' },
		{ heading: 'source references', holds: 'text' },
		...counted.trackedBrands.flatMap(({ name }): Column[] => [
			{ heading: `mention: ${name}`, holds: 'number' },
			{ heading: `citation: ${name}`, holds: 'number' }
		]),
		{ heading: 'hits', holds: 'detail' }
	];
	async function* pages(): AsyncGenerator<Cell[][]> {
		for await (const page of counted.pages) {
			yield page.map((answer) => {
				// A question added since the file began is in no group of those read then.
				const groups = questions.get(answer.questionId)?.groups ?? [];
				// Whether the answer holds a hit of the kind of the brand, as 1 or 0.
				const flag = (kind: HitBehind['kind'], trackedBrandId: string) =>
					answer.hits.some((h) => h.kind === kind && h.trackedBrandId === trackedBrandId) ? 1 : 0;
				return [
					answer.id,
					answer.day,
					answer.askedAt.toISOString(),
					answer.provider,
					answer.modelAskedFor,
					answer.modelThatAnswered,
					answer.settings.effort,
					answer.settings.webSearch ? 1 : 0,
					answer.settings.country,
					answer.trigger,
					answer.finishReason,
					answer.questionId,
					answer.question,
					answer.askedAs ?? answer.question,
					...counted.groupings.map(
						(grouping) => groups.find((g) => g.grouping === grouping)?.group ?? null
					),
					answer.text,
					linesOf(answer.sourceReferences),
					...counted.trackedBrands.flatMap(({ trackedBrandId }) => [
						flag('mention', trackedBrandId),
						flag('citation', trackedBrandId)
					]),
					detailOf(answer.hits)
				];
			});
		}
	}
	return { columns, pages: pages() };
}

/**
 * The source references, one per line, each an address followed by the
 * address a redirect led to, where one was followed; nothing for none.
 */
function linesOf(references: SourceReference[]): string | null {
	if (references.length === 0) return null;
	return references
		.map(({ url, redirect }) => (redirect?.followed ? `${url} ${redirect.finalUrl}` : url))
		.join('\n');
}

/**
 * An answer's hits in detail: each mention with its tracked brand and name
 * variant, and each citation with its tracked brand, domain and address.
 */
function detailOf(hits: HitBehind[]): Detail {
	return hits.map((hit): Detail[number] =>
		hit.kind === 'mention'
			? {
					kind: hit.kind,
					trackedBrandId: hit.trackedBrandId,
					trackedBrand: hit.brand,
					nameVariant: hit.nameVariant
				}
			: {
					kind: hit.kind,
					trackedBrandId: hit.trackedBrandId,
					trackedBrand: hit.brand,
					domain: hit.domain,
					address: hit.address
				}
	);
}

/**
 * The daily counts: for each day, provider and question with answers
 * counted, a row of each tracked brand, with the question's group in each
 * grouping, whether the brand is the own brand, as 1 or 0, and the answers
 * and how many of them mention, cite and expose the brand.
 */
async function dailyCountsFile(db: Database, request: ExportRequest): Promise<Table> {
	const counts = await dailyCounts(db, request);
	const brands = new Map(counts.trackedBrands.map((b) => [b.trackedBrandId, b]));
	const questions = new Map(counts.questions.map((q) => [q.questionId, q]));
	const columns: Column[] = [
		{ heading: 'day', holds: 'day' },
		{ heading: 'provider', holds: 'text' },
		{ heading: 'question id', holds: 'text' },
		{ heading: 'question', holds: 'text' },
		...counts.groupings.map((grouping): Column => ({ heading: grouping, holds: 'text' })),
		{ heading: 'tracked brand id', holds: 'text' },
		{ heading: 'tracked brand', holds: 'text' },
		{ heading: 'own', holds: 'number' },
		{ heading: 'answers', holds: 'number' },
		{ heading: 'mentions', holds: 'number' },
		{ heading: 'citations', holds: 'number' },
		{ heading: 'exposures', holds: 'number' }
	];
	async function* pages(): AsyncGenerator<Cell[][]> {
		for await (const page of counts.pages) {
			yield page.map((row) => {
				const question = questions.get(row.questionId)!;
				const brand = brands.get(row.trackedBrandId)!;
				return [
					row.day,
					row.provider,
					row.questionId,
					question.text,
					...counts.groupings.map(
						(grouping) => question.groups.find((g) => g.grouping === grouping)?.group ?? null
					),
					row.trackedBrandId,
					brand.name,
					brand.own ? 1 : 0,
					row.answers,
					row.mentions,
					row.citations,
					row.exposures
				];
			});
		}
	}
	return { columns, pages: pages() };
}

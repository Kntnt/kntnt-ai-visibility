// The exports: the files a user downloads from the Overview, and that the
// `export` command writes, as columns and rows for a writer to turn into a
// format. Their rows come from the metrics module, so that a file never
// disagrees with the Overview, and in pages, so that they are never all
// held at once.
import type { ExportFile } from '#lib/exports.ts';
import type { Database } from './db/index.ts';
import { dailyCounts, type MetricsRequest } from './metrics.ts';
import type { Cell, Column, Table } from './writers/table.ts';

/** What a file is asked for: what the metrics are, but the daily values, and which file. */
export interface ExportRequest extends Omit<MetricsRequest, 'daily'> {
	file: ExportFile;
}

/**
 * Gives the columns and the rows of the file for the organisation's answers
 * counted in the period under the filters, as the metrics count them.
 */
export async function exportFile(db: Database, request: ExportRequest): Promise<Table> {
	return dailyCountsFile(db, request);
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

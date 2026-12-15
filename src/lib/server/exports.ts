// The exports: the files a user downloads from the Overview, and that the
// `export` command writes, as columns and rows for a writer to turn into a
// format. Their rows come from the metrics module, so that a file never
// disagrees with the Overview, and in pages, so that they are never all
// held at once.
import type { SourceReference } from '#lib/analysis/index.ts';
import type { ExportFile } from '#lib/exports.ts';
import type { Database } from './db/index.ts';
import {
	allMetrics,
	answersCounted,
	dailyCounts,
	restOnAnswers,
	workOutMetrics,
	type Change,
	type ComparisonKind,
	type HitBehind,
	type Metric,
	type MetricsRequest,
	type Share,
	type TrackedBrand,
	type Values
} from './metrics.ts';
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
	return files[request.file](db, request);
}

/** What gives each file's columns and rows. */
const files: Record<ExportFile, (db: Database, request: ExportRequest) => Promise<Table>> = {
	answers: answersFile,
	figures: figuresFile,
	'daily-counts': dailyCountsFile
};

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
 * The columns of the figures: what a value is of, by its breakdown, its
 * row, its tracked brand and its metric; the value, with its margin of
 * error as the rate's lower and upper bounds; the comparison's value, with
 * its kind; and the change, with its margin of error, and whether it is
 * clear, as 1 or 0. The rates and their bounds are shares from 0 to 1, and
 * the change and its bounds are in percentage points.
 */
const figureColumns: Column[] = [
	{ heading: 'breakdown', holds: 'text' },
	{ heading: 'question id', holds: 'text' },
	{ heading: 'question', holds: 'text' },
	{ heading: 'provider', holds: 'text' },
	{ heading: 'grouping', holds: 'text' },
	{ heading: 'group', holds: 'text' },
	{ heading: 'day', holds: 'day' },
	{ heading: 'tracked brand id', holds: 'text' },
	{ heading: 'tracked brand', holds: 'text' },
	{ heading: 'metric', holds: 'text' },
	{ heading: 'answers with a hit', holds: 'number' },
	{ heading: 'basis', holds: 'number' },
	{ heading: 'rate', holds: 'number' },
	{ heading: 'rate lower bound', holds: 'number' },
	{ heading: 'rate upper bound', holds: 'number' },
	{ heading: 'comparison', holds: 'text' },
	{ heading: 'comparison answers with a hit', holds: 'number' },
	{ heading: 'comparison basis', holds: 'number' },
	{ heading: 'comparison rate', holds: 'number' },
	{ heading: 'change', holds: 'number' },
	{ heading: 'change lower bound', holds: 'number' },
	{ heading: 'change upper bound', holds: 'number' },
	{ heading: 'clear', holds: 'number' }
];

/**
 * What a value of the figures is of: its breakdown, which is the own
 * brand's values in total, every tracked brand's, the own brand's by
 * question, by provider or by group, or every tracked brand's daily values;
 * its row of the breakdown; and its tracked brand.
 */
interface ValueOf {
	breakdown: 'total' | 'brand' | 'question' | 'provider' | 'group' | 'daily';
	/** The question of a row by question. */
	question?: { questionId: string; text: string };
	/** The provider of a row by provider. */
	provider?: string;
	/** The grouping and the group of a row by group, the group null for the answers in none of the grouping's groups. */
	group?: { grouping: string; group: string | null };
	/** The day of a daily value, the last of its 28 days. */
	day?: string;
	/** None where the organisation has no own brand. */
	brand: TrackedBrand | undefined;
}

/**
 * The figures: every value the Overview can show for the period, comparison
 * and filters, whatever it shows at the moment, a row for each metric of
 * each, from the metrics with their daily values. First the own brand's in
 * total; then, of what has answers in the period or the comparison, as the
 * Overview's tables, every tracked brand's, and the own brand's by question,
 * by provider and by group, each in the order of the settings; and last
 * every tracked brand's daily value of each day, oldest first, with the
 * comparison's day's, which has no change.
 */
async function figuresFile(db: Database, request: ExportRequest): Promise<Table> {
	const metrics = await workOutMetrics(db, { ...request, daily: true });
	const kind = metrics.comparison.kind === 'none' ? null : metrics.comparison.kind;
	const own = metrics.brands.find((brand) => brand.own);
	/** The rows of each metric of the values. */
	const rowsOf = (of: ValueOf, values: Values) =>
		allMetrics.map((metric) => {
			const { comparison, change, ...value } = values[metric];
			return figureRow(of, metric, value, kind === null ? null : { kind, ...comparison! }, change);
		});
	// The metrics are worked out already, and the rows only follow from them, but a table gives its rows as a stream.
	// eslint-disable-next-line @typescript-eslint/require-await
	async function* pages(): AsyncGenerator<Cell[][]> {
		yield rowsOf({ breakdown: 'total', brand: own }, metrics.total);
		if (restOnAnswers(metrics.total)) {
			yield metrics.brands.flatMap((brand) => rowsOf({ breakdown: 'brand', brand }, brand));
		}
		yield metrics.byQuestion
			.filter(restOnAnswers)
			.flatMap((question) => rowsOf({ breakdown: 'question', question, brand: own }, question));
		yield metrics.byProvider
			.filter(restOnAnswers)
			.flatMap((values) =>
				rowsOf({ breakdown: 'provider', provider: values.provider, brand: own }, values)
			);
		yield metrics.byGroup.flatMap(({ grouping, groups }) =>
			groups
				.filter(restOnAnswers)
				.flatMap((values) =>
					rowsOf(
						{ breakdown: 'group', group: { grouping, group: values.group }, brand: own },
						values
					)
				)
		);
		for (const { day, brands, comparison } of metrics.daily!) {
			yield metrics.brands.flatMap((brand, i) =>
				allMetrics.map((metric) =>
					figureRow(
						{ breakdown: 'daily', day, brand },
						metric,
						brands[i][metric],
						kind === null ? null : { kind, ...comparison!.brands[i][metric] },
						null
					)
				)
			);
		}
	}
	return { columns: figureColumns, pages: pages() };
}

/**
 * A row of the figures: what its value is of, the metric, the value, the
 * comparison's value, with its kind, and the change. A comparison with no
 * answers is left empty, as the change is where there is none.
 */
function figureRow(
	of: ValueOf,
	metric: Metric,
	value: Share,
	comparison: (Share & { kind: ComparisonKind }) | null,
	change: Change | null
): Cell[] {
	const compared = comparison === null || comparison.basis === 0 ? null : comparison;
	return [
		of.breakdown,
		of.question?.questionId ?? null,
		of.question?.text ?? null,
		of.provider ?? null,
		of.group?.grouping ?? null,
		of.group?.group ?? null,
		of.day ?? null,
		of.brand?.trackedBrandId ?? null,
		of.brand?.name ?? null,
		metric,
		value.answersWithHit,
		value.basis,
		value.rate,
		value.marginOfError?.low ?? null,
		value.marginOfError?.high ?? null,
		compared?.kind ?? null,
		compared?.answersWithHit ?? null,
		compared?.basis ?? null,
		compared?.rate ?? null,
		change?.points ?? null,
		change?.marginOfError.low ?? null,
		change?.marginOfError.high ?? null,
		change === null ? null : change.clear ? 1 : 0
	];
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

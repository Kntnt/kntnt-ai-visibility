// The exports: the files a user downloads from the Overview, and that the
// `export` command writes, as what each holds, its columns and its rows, for
// a writer to turn into a format. Their rows come from the metrics module,
// so that a file never disagrees with the Overview, and in pages, so that
// they are never all held at once.
import { eq } from 'drizzle-orm';
import type { SourceReference } from '#lib/analysis/index.ts';
import { exportFileNames, type ExportFile } from '#lib/exports.ts';
import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import { locales } from '#lib/paraglide/runtime.js';
import type { Database } from './db/index.ts';
import { organisation } from './db/schema.ts';
import { filterOptionsOf } from './filter-options.ts';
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
	type QuestionNow,
	type Share,
	type TrackedBrand,
	type Values
} from './metrics.ts';
import type { About, Cell, Column, Detail, Table } from './writers/table.ts';

/** What a file is asked for: what the metrics are, but the daily values, which file, and when it is made. */
export interface ExportRequest extends Omit<MetricsRequest, 'daily'> {
	file: ExportFile;
	madeAt: Date;
}

/**
 * Gives a file of the organisation's, of the answers counted in the period
 * under the filters, as the metrics count them: the answers themselves, the
 * figures with the comparison asked for, or the daily counts. Each comes
 * with what it holds, its columns and its rows, page by page.
 */
export async function exportFile(db: Database, request: ExportRequest): Promise<Table> {
	const { comparison, ...table } = await files[request.file](db, request);
	return {
		about: await aboutOf(db, request, comparison),
		title: inEachLanguage((locale) => exportFileNames[request.file]({}, { locale })),
		...table
	};
}

/** A file's columns and rows, with what its values are compared with, if they are. */
type FileTable = Omit<Table, 'about' | 'title'> & { comparison: About['comparison'] };

/** What gives each file's columns and rows. */
const files: Record<ExportFile, (db: Database, request: ExportRequest) => Promise<FileTable>> = {
	answers: answersFile,
	figures: figuresFile,
	'daily-counts': dailyCountsFile
};

/**
 * What the file holds: the organisation, with its time zone; the file and
 * the period; the comparison; the filters, the providers by the settings'
 * names, the groups each with its grouping, in the order of the settings,
 * and the question with its text; and when it was made.
 */
async function aboutOf(
	db: Database,
	request: ExportRequest,
	comparison: About['comparison']
): Promise<About> {
	const [held] = await db
		.select({ slug: organisation.slug, name: organisation.name, timeZone: organisation.timeZone })
		.from(organisation)
		.where(eq(organisation.id, request.organisationId));
	const options = await filterOptionsOf(db, request.organisationId);
	const asked = new Set(request.groups ?? []);
	const question = request.question;
	return {
		organisation: held,
		file: request.file,
		period: request.period,
		comparison,
		filters: {
			providers: request.providers ?? [],
			groups: options.groupings.flatMap(({ grouping, groups }) =>
				groups.filter(({ group }) => asked.has(group)).map(({ group }) => ({ grouping, group }))
			),
			question:
				question === undefined
					? null
					: { id: question, text: options.questions.find((q) => q.id === question)?.text ?? null }
		},
		madeAt: request.madeAt
	};
}

/** A message of a column's heading, which takes nothing but the language. */
type HeadingMessage = (inputs: Record<string, never>, options: { locale: Language }) => string;

/** A column of what it holds, by its heading in English, and in each language by the message's words. */
function column(heading: string, holds: Column['holds'], message: HeadingMessage): Column {
	return { heading, headings: inEachLanguage((locale) => message({}, { locale })), holds };
}

/** The words in each language. */
function inEachLanguage(words: (language: Language) => string): Record<Language, string> {
	return Object.fromEntries(locales.map((language) => [language, words(language)])) as Record<
		Language,
		string
	>;
}

/**
 * The answers: a row of each answer counted, oldest first by day and time,
 * with its day and time, what it was asked with, how it ended, its question
 * as it is now and as it was asked, the question's group in each grouping,
 * its text and source references, and for each tracked brand, whether it
 * mentions it and whether it cites it, as 1 or 0. Its hits in detail, by
 * name variant, and by domain and address, are a column of detail.
 */
async function answersFile(db: Database, request: ExportRequest): Promise<FileTable> {
	const counted = await answersCounted(db, request);
	const questions = new Map(counted.questions.map((q) => [q.questionId, q]));
	const columns: Column[] = [
		column('answer id', 'text', m.export_answer_id),
		column('day', 'day', m.export_day),
		column('time', 'time', m.export_time),
		column('provider', 'text', m.export_provider),
		column('model asked for', 'text', m.export_model_asked_for),
		column('model that answered', 'text', m.export_model_that_answered),
		column('effort', 'text', m.export_effort),
		column('web search', 'number', m.export_web_search),
		column('country', 'text', m.export_country),
		column('run started by', 'text', m.export_run_started_by),
		column('ended', 'text', m.export_ended),
		column('question id', 'text', m.export_question_id),
		column('question', 'text', m.export_question),
		column('asked as', 'text', m.export_asked_as),
		...groupingColumns(counted.groupings),
		column('text', 'text', m.export_text),
		column('source references', 'text', m.export_source_references),
		...counted.trackedBrands.flatMap(({ name: brand }): Column[] => [
			{
				heading: `mention: ${brand}`,
				headings: inEachLanguage((locale) => m.export_mention({ brand }, { locale })),
				holds: 'number'
			},
			{
				heading: `citation: ${brand}`,
				headings: inEachLanguage((locale) => m.export_citation({ brand }, { locale })),
				holds: 'number'
			}
		]),
		// Only a format of records, which writes it in English, writes the detail.
		{ heading: 'hits', holds: 'detail' }
	];
	async function* pages(): AsyncGenerator<Cell[][]> {
		for await (const page of counted.pages) {
			yield page.map((answer) => {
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
					// A question added since the file began is in no group of those read then.
					...groupCells(counted.groupings, questions.get(answer.questionId)),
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
	return { columns, pages: pages(), comparison: null };
}

/** A column of each grouping, headed by its name, which holds the group of the row's question in it. */
function groupingColumns(groupings: string[]): Column[] {
	return groupings.map((grouping): Column => ({ heading: grouping, holds: 'text' }));
}

/** The cells of the groupings' columns: the question's group in each grouping, or nothing where it is in none of it. */
function groupCells(groupings: string[], question: QuestionNow | undefined): Cell[] {
	const groups = question?.groups ?? [];
	return groupings.map((grouping) => groups.find((g) => g.grouping === grouping)?.group ?? null);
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
 * the change and its bounds are differences of them, from −1 to 1, in the
 * same unit, so that a spreadsheet shows them alike, as percentages.
 */
const figureColumns: Column[] = [
	column('breakdown', 'text', m.export_breakdown),
	column('question id', 'text', m.export_question_id),
	column('question', 'text', m.export_question),
	column('provider', 'text', m.export_provider),
	column('grouping', 'text', m.export_grouping),
	column('group', 'text', m.export_group),
	column('day', 'day', m.export_day),
	column('tracked brand id', 'text', m.export_tracked_brand_id),
	column('tracked brand', 'text', m.export_tracked_brand),
	column('metric', 'text', m.export_metric),
	column('answers with a hit', 'number', m.export_answers_with_a_hit),
	column('basis', 'number', m.export_basis),
	column('rate', 'rate', m.export_rate),
	column('rate lower bound', 'rate', m.export_rate_lower_bound),
	column('rate upper bound', 'rate', m.export_rate_upper_bound),
	column('comparison', 'text', m.export_comparison),
	column('comparison answers with a hit', 'number', m.export_comparison_answers_with_a_hit),
	column('comparison basis', 'number', m.export_comparison_basis),
	column('comparison rate', 'rate', m.export_comparison_rate),
	column('change', 'rate', m.export_change),
	column('change lower bound', 'rate', m.export_change_lower_bound),
	column('change upper bound', 'rate', m.export_change_upper_bound),
	column('clear', 'number', m.export_clear)
];

/**
 * Where a value of the figures belongs: its breakdown, which is the own
 * brand's values in total, every tracked brand's, the own brand's by
 * question, by provider or by group, or every tracked brand's daily values;
 * its row of the breakdown; and its tracked brand.
 */
interface ValuePlace {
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
async function figuresFile(db: Database, request: ExportRequest): Promise<FileTable> {
	const metrics = await workOutMetrics(db, { ...request, daily: true });
	const kind = metrics.comparison.kind === 'none' ? null : metrics.comparison.kind;
	const own = metrics.brands.find((brand) => brand.own);
	/** The rows of each metric of the values. */
	const rowsOf = (place: ValuePlace, values: Values) =>
		allMetrics.map((metric) => {
			const { comparison, change, ...value } = values[metric];
			return figureRow(
				place,
				metric,
				value,
				kind === null ? null : { kind, ...comparison! },
				change
			);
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
	return {
		columns: figureColumns,
		pages: pages(),
		comparison:
			metrics.comparison.kind === 'none'
				? null
				: { kind: metrics.comparison.kind, ...metrics.comparison.window }
	};
}

/**
 * A row of the figures: where its value belongs, the metric, the value, the
 * comparison's value, with its kind, and the change. A comparison with no
 * answers is left empty, as the change is where there is none.
 */
function figureRow(
	place: ValuePlace,
	metric: Metric,
	value: Share,
	comparison: (Share & { kind: ComparisonKind }) | null,
	change: Change | null
): Cell[] {
	const compared = comparison === null || comparison.basis === 0 ? null : comparison;
	return [
		place.breakdown,
		place.question?.questionId ?? null,
		place.question?.text ?? null,
		place.provider ?? null,
		place.group?.grouping ?? null,
		place.group?.group ?? null,
		place.day ?? null,
		place.brand?.trackedBrandId ?? null,
		place.brand?.name ?? null,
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
		change?.difference ?? null,
		change?.interval.low ?? null,
		change?.interval.high ?? null,
		change === null ? null : change.clear ? 1 : 0
	];
}

/**
 * The daily counts: for each day, provider and question with answers
 * counted, a row of each tracked brand, with the question's group in each
 * grouping, whether the brand is the own brand, as 1 or 0, and the answers
 * and how many of them mention, cite and expose the brand.
 */
async function dailyCountsFile(db: Database, request: ExportRequest): Promise<FileTable> {
	const counts = await dailyCounts(db, request);
	const brands = new Map(counts.trackedBrands.map((b) => [b.trackedBrandId, b]));
	const questions = new Map(counts.questions.map((q) => [q.questionId, q]));
	const columns: Column[] = [
		column('day', 'day', m.export_day),
		column('provider', 'text', m.export_provider),
		column('question id', 'text', m.export_question_id),
		column('question', 'text', m.export_question),
		...groupingColumns(counts.groupings),
		column('tracked brand id', 'text', m.export_tracked_brand_id),
		column('tracked brand', 'text', m.export_tracked_brand),
		column('own', 'number', m.export_own),
		column('answers', 'number', m.export_answers),
		column('mentions', 'number', m.export_mentions),
		column('citations', 'number', m.export_citations),
		column('exposures', 'number', m.export_exposures)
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
					...groupCells(counts.groupings, question),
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
	return { columns, pages: pages(), comparison: null };
}

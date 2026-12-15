import { and, eq } from 'drizzle-orm';
import { changeInWords, type ChangeKind } from '#lib/change-records.ts';
import {
	readOverviewAddress,
	type FilterOptions,
	type OverviewChoice
} from '#lib/overview/address.ts';
import { answersPerPage, type AnswersShown, type FigureAsked } from '#lib/overview/answers.ts';
import { answerText } from './answer-text.ts';
import { dayIn } from './clock.ts';
import type { Database } from './db/index.ts';
import { organisation, trackedBrand } from './db/schema.ts';
import { filterOptionsOf } from './filter-options.ts';
import {
	answersBehind,
	firstDayWithAnswers,
	workOutMetrics,
	type AnsweringModel,
	type BrandValues,
	type Comparison,
	type ComparisonKind,
	type DailyValues,
	type GroupValues,
	type Metric,
	type Metrics,
	type MetricsRequest,
	type ProviderValues,
	type QuestionValues,
	type Share,
	type Values
} from './metrics.ts';
import { providerName } from '../../worker/providers.ts';

/** What the Overview shows, for the period, comparison, filters and competitors its address chooses. */
export interface Overview {
	/** The period, comparison, filters and competitors shown, as the address chooses them. */
	choice: OverviewChoice;
	/** What the filters can choose from. */
	options: FilterOptions;
	/** Today, in the organisation's time zone, as `YYYY-MM-DD`, which the presets' days and the days a period can hold depend on. */
	today: string;
	/** The first day that holds a counted answer, whatever the filters, or null when none does. */
	firstDayWithAnswers: string | null;
	/** The organisation's time zone, which the times of its answers are written in. */
	timeZone: string;
	/** The own brand's name, or null where the settings name none. */
	ownBrand: string | null;
	/** The own brand's id, or null where the settings name none. */
	ownBrandId: string | null;
	/** What the values are compared with. */
	comparison: Comparison;
	/** Whether the window of each kind of comparison holds an answer counted under the same filters. */
	comparisonsHoldAnswers: Record<ComparisonKind, boolean>;
	/** The own brand's values in the period. */
	values: Values;
	/** How many answers in the period await analysis, and the first day they are from. */
	awaitingAnalysis: { answers: number; from: string | null };
	/** The change records whose day lies in the period, newest first, each in words in the reader's language. */
	changeRecords: { day: string; kind: ChangeKind; description: string }[];
	/** What the charts draw, day by day. */
	daily: OverviewDaily;
	/** What the Breakdown card's tables hold. */
	breakdown: OverviewBreakdown;
}

/**
 * What the Breakdown card's tables hold: rows only for what has answers in
 * the period or in the comparison, each in the order of the settings.
 */
export interface OverviewBreakdown {
	/** The own brand's values for each question, with its text, status and groups. */
	questions: QuestionValues[];
	/** Every tracked brand's values, the own brand first; none where neither window holds an answer. */
	brands: BrandValues[];
	/** The own brand's values for each provider chosen, with the models that answered in the period. */
	providers: (ProviderValues & { models: AnsweringModel[] })[];
	/** The own brand's values for each group of each grouping, the row for no group last. */
	groupings: { grouping: string; groups: GroupValues[] }[];
}

/**
 * What the charts draw: for every day of the period, the values of the 28
 * days up to it, of the brands whose curves they draw and of the own brand in
 * the comparison.
 */
export interface OverviewDaily {
	/** The period's days, oldest first, each with the comparison's day in its place, or null without a comparison. */
	days: { day: string; comparisonDay: string | null }[];
	/** Every competitor, in the order of the settings, whose curve the charts can show. */
	competitors: { trackedBrandId: string; name: string }[];
	/**
	 * The brands whose curves the charts draw, each with its shares in the
	 * order of the days: the own brand first, then the competitors shown, in
	 * the order of the settings.
	 */
	brands: DailySeries[];
	/** The own brand's shares in the comparison, in the order of the days; null without a comparison. */
	comparison: Record<Metric, Share[]> | null;
}

/** A tracked brand's daily shares of each metric, in the order of the days. */
export interface DailySeries {
	trackedBrandId: string;
	name: string;
	own: boolean;
	shares: Record<Metric, Share[]>;
}

/** What the Overview is asked for: its organisation, its query string, and when. */
interface OverviewAsked {
	organisationId: string;
	/** The query string of its address, which chooses what it shows. */
	query: URLSearchParams;
	/** Now, whose day in the organisation's time zone the presets end before. */
	now: Date;
}

/**
 * Works out what the Overview shows of the organisation's measurement, from
 * the metrics module, for the period, comparison and filters that the query
 * string chooses, on the day the instant falls on in the organisation's time
 * zone. Every figure on the page comes from the one request.
 */
export async function workOutOverview(db: Database, asked: OverviewAsked): Promise<Overview> {
	const { choice, today, options, timeZone } = await readChoice(db, asked);
	const metrics = await workOutMetrics(db, {
		...metricsRequest(asked.organisationId, choice),
		daily: true
	});
	const own = metrics.brands.find((b) => b.own);
	return {
		choice,
		options,
		...today,
		timeZone,
		ownBrand: own?.name ?? null,
		ownBrandId: own?.trackedBrandId ?? null,
		comparison: metrics.comparison,
		comparisonsHoldAnswers: metrics.comparisonsHoldAnswers,
		values: metrics.total,
		awaitingAnalysis: {
			answers: metrics.awaitingAnalysis,
			from: metrics.firstDayAwaitingAnalysis
		},
		// Newest first, those of a day in the order the metrics give them.
		changeRecords: metrics.changeRecords
			.filter((r) => r.inPeriod)
			.map((r) => ({ day: r.day, kind: r.kind, description: changeInWords(r) }))
			.sort((a, b) => b.day.localeCompare(a.day)),
		daily: overviewDaily(metrics, choice.show),
		breakdown: overviewBreakdown(metrics)
	};
}

/**
 * What the Breakdown card's tables hold of the metrics: the rows of what has
 * answers in the period or in the comparison.
 */
function overviewBreakdown(metrics: Metrics): OverviewBreakdown {
	const answered = (values: Values) =>
		values.basis > 0 || (values.exposure.comparison?.basis ?? 0) > 0;
	return {
		questions: metrics.byQuestion.filter(answered),
		brands: answered(metrics.total) ? metrics.brands : [],
		providers: metrics.byProvider.filter(answered).map((values) => ({
			...values,
			models: metrics.models.find((m) => m.provider === values.provider)?.models ?? []
		})),
		groupings: metrics.byGroup.map(({ grouping, groups }) => ({
			grouping,
			groups: groups.filter(answered)
		}))
	};
}

/**
 * What the charts draw of the daily values: the curves of the own brand and
 * of the competitors shown, and the own brand's curves in the comparison.
 */
function overviewDaily(metrics: Metrics, shown: string[]): OverviewDaily {
	const daily = metrics.daily ?? [];
	// The brands drawn, each with its place among the brands, which each day's values keep.
	const drawn = metrics.brands.flatMap((brand, i) =>
		brand.own || shown.includes(brand.trackedBrandId) ? [{ brand, i }] : []
	);
	const ownBrand = drawn.find(({ brand }) => brand.own);
	return {
		days: daily.map((d) => ({ day: d.day, comparisonDay: d.comparison?.day ?? null })),
		competitors: metrics.brands
			.filter((brand) => !brand.own)
			.map(({ trackedBrandId, name }) => ({ trackedBrandId, name })),
		brands: drawn.map(({ brand: { trackedBrandId, name, own }, i }) => ({
			trackedBrandId,
			name,
			own,
			shares: sharesOf(daily, (d) => d.brands[i])
		})),
		comparison:
			ownBrand === undefined || metrics.comparison.window === null
				? null
				: sharesOf(daily, (d) => d.comparison!.brands[ownBrand.i])
	};
}

/** The shares of each metric that `of` picks out of each day's values, in the order of the days. */
function sharesOf(
	daily: DailyValues[],
	of: (day: DailyValues) => Record<Metric, Share>
): Record<Metric, Share[]> {
	return {
		exposure: daily.map((d) => of(d).exposure),
		mention: daily.map((d) => of(d).mention),
		citation: daily.map((d) => of(d).citation)
	};
}

/**
 * Gives a page of the answers behind one of the Overview's figures, for the
 * period and filters that the query string chooses, as the figures are
 * worked out for them, so that their number is the figure. Each answer's
 * text is rendered here, formatted and raw, with its hits marked.
 */
export async function answersBehindOverview(
	db: Database,
	asked: OverviewAsked & FigureAsked & { page: number }
): Promise<AnswersShown> {
	const { choice } = await readChoice(db, asked);
	const { figure, row, page } = asked;
	const { count, answers } = await answersBehind(db, {
		...metricsRequest(asked.organisationId, choice),
		figure,
		row,
		page,
		perPage: answersPerPage
	});
	return {
		count,
		answers: answers.map(({ text, positions, ...answer }) => ({
			...answer,
			text: answerText({ text, positions }),
			providerName: providerName(answer.provider)
		}))
	};
}

/**
 * What the metrics are asked for, for the period, comparison and filters
 * that the Overview's query string chooses, falling back from a value as the
 * Overview does: what a download of one of its files is worked out for.
 */
export async function overviewRequest(db: Database, asked: OverviewAsked): Promise<MetricsRequest> {
	const { choice } = await readChoice(db, asked);
	return metricsRequest(asked.organisationId, choice);
}

/**
 * What the Overview's query string chooses, on the day the instant falls on
 * in the organisation's time zone, with what it depends on: that day and the
 * first with a counted answer, the providers and groups the filters can
 * choose from, and the competitors the charts can show; and the time zone.
 */
async function readChoice(
	db: Database,
	{ organisationId, query, now }: OverviewAsked
): Promise<{
	choice: OverviewChoice;
	today: Pick<Overview, 'today' | 'firstDayWithAnswers'>;
	options: FilterOptions;
	timeZone: string;
}> {
	const [held] = await db
		.select({ timeZone: organisation.timeZone })
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	const today = {
		today: dayIn(held.timeZone, now),
		firstDayWithAnswers: await firstDayWithAnswers(db, organisationId)
	};
	const options = await filterOptionsOf(db, organisationId);
	const competitors = await db
		.select({ id: trackedBrand.id })
		.from(trackedBrand)
		.where(and(eq(trackedBrand.organisationId, organisationId), eq(trackedBrand.own, false)));
	return {
		choice: readOverviewAddress(
			query,
			today,
			options,
			competitors.map(({ id }) => id)
		),
		today,
		options,
		timeZone: held.timeZone
	};
}

/**
 * What the metrics are asked for, for what the Overview's address chooses:
 * its period and comparison, and the answers of the providers chosen, and of
 * the one question or the groups chosen, all where none are.
 */
function metricsRequest(organisationId: string, choice: OverviewChoice): MetricsRequest {
	return {
		organisationId,
		period: choice.period,
		comparison: choice.comparison,
		providers: choice.providers,
		groups: choice.groups.flatMap((g) => g.groups),
		question: choice.question
	};
}

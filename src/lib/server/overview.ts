import { and, eq } from 'drizzle-orm';
import { readOverviewAddress, type OverviewChoice } from '#lib/overview/address.ts';
import { dayIn } from './clock.ts';
import type { Database } from './db/index.ts';
import { organisation, schedule, trackedBrand } from './db/schema.ts';
import {
	firstDayWithAnswers,
	workOutMetrics,
	type ChangeRecord,
	type Comparison,
	type ComparisonKind,
	type DailyValues,
	type Metric,
	type Metrics,
	type Share,
	type Values
} from './metrics.ts';

/** What the Overview shows, for the period and comparison its address chooses. */
export interface Overview {
	/** The period, the comparison and the competitors shown, as the address chooses them. */
	choice: OverviewChoice;
	/** Today, in the organisation's time zone, as `YYYY-MM-DD`, which the presets' days and the days a period can hold depend on. */
	today: string;
	/** The first day that holds a counted answer, whatever the filters, or null when none does. */
	firstDayWithAnswers: string | null;
	/** Whether the organisation has settings, which an import gives it. */
	hasSettings: boolean;
	/** The own brand's name, or null where the settings name none. */
	ownBrand: string | null;
	/** What the values are compared with. */
	comparison: Comparison;
	/** Whether the window of each kind of comparison holds an answer counted under the same filters. */
	comparisonsHoldAnswers: Record<ComparisonKind, boolean>;
	/** The own brand's values in the period. */
	values: Values;
	/** How many answers in the period await analysis, and the first day they are from. */
	awaitingAnalysis: { answers: number; from: string | null };
	/** The change records whose day lies in the period, newest first. */
	changeRecords: Omit<ChangeRecord, 'inPeriod' | 'inComparison'>[];
	/** What the charts draw, day by day. */
	daily: OverviewDaily;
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

/**
 * Works out what the Overview shows of the organisation's measurement, from
 * the metrics module, for the period, comparison and competitors that the
 * query string chooses, on the day the instant falls on in the
 * organisation's time zone.
 */
export async function workOutOverview(
	db: Database,
	{ organisationId, query, now }: { organisationId: string; query: URLSearchParams; now: Date }
): Promise<Overview> {
	const [held] = await db
		.select({ timeZone: organisation.timeZone, scheduled: schedule.organisationId })
		.from(organisation)
		.leftJoin(schedule, eq(schedule.organisationId, organisation.id))
		.where(eq(organisation.id, organisationId));
	const today = {
		today: dayIn(held.timeZone, now),
		firstDayWithAnswers: await firstDayWithAnswers(db, organisationId)
	};
	const competitors = await db
		.select({ id: trackedBrand.id })
		.from(trackedBrand)
		.where(and(eq(trackedBrand.organisationId, organisationId), eq(trackedBrand.own, false)));
	const choice = readOverviewAddress(query, today, {
		competitors: competitors.map(({ id }) => id)
	});
	const metrics = await workOutMetrics(db, {
		organisationId,
		period: choice.period,
		comparison: choice.comparison,
		daily: true
	});
	return {
		choice,
		...today,
		hasSettings: held.scheduled !== null,
		ownBrand: metrics.brands.find((b) => b.own)?.name ?? null,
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
			.map(({ day, kind, description }) => ({ day, kind, description }))
			.sort((a, b) => b.day.localeCompare(a.day)),
		daily: overviewDaily(metrics, choice.show)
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

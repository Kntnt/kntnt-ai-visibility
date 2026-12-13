import { eq } from 'drizzle-orm';
import { readOverviewAddress, type OverviewChoice } from '#lib/overview/address.ts';
import { dayIn } from './clock.ts';
import type { Database } from './db/index.ts';
import { organisation, schedule } from './db/schema.ts';
import {
	firstDayWithAnswers,
	workOutMetrics,
	type ChangeRecord,
	type Comparison,
	type ComparisonKind,
	type Values
} from './metrics.ts';

/** What the Overview shows, for the period and comparison its address chooses. */
export interface Overview {
	/** The period and comparison, as the address chooses them. */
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
}

/**
 * Works out what the Overview shows of the organisation's measurement, from
 * the metrics module, for the period and comparison that the query string
 * chooses, on the day the instant falls on in the organisation's time zone.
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
	const choice = readOverviewAddress(query, today);
	const metrics = await workOutMetrics(db, {
		organisationId,
		period: choice.period,
		comparison: choice.comparison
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
			.sort((a, b) => b.day.localeCompare(a.day))
	};
}

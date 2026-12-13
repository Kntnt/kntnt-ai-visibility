import { eq } from 'drizzle-orm';
import { readOverviewAddress, type OverviewChoice } from '#lib/overview/address.ts';
import type { FigureAsked } from '#lib/overview/answers.ts';
import { dayIn } from './clock.ts';
import type { Database } from './db/index.ts';
import { organisation, schedule } from './db/schema.ts';
import {
	answersBehind,
	firstDayWithAnswers,
	workOutMetrics,
	type AnswersBehind,
	type ChangeRecord,
	type Comparison,
	type MetricsRequest,
	type Values
} from './metrics.ts';

/** What the Overview shows, for the period and comparison its address chooses. */
export interface Overview {
	/** The period and comparison, as the address chooses them. */
	choice: OverviewChoice;
	/** Whether the organisation has settings, which an import gives it. */
	hasSettings: boolean;
	/** The organisation's time zone, which the times of its answers are written in. */
	timeZone: string;
	/** The own brand's name, or null where the settings name none. */
	ownBrand: string | null;
	/** The own brand's id, or null where the settings name none. */
	ownBrandId: string | null;
	/** What the values are compared with. */
	comparison: Comparison;
	/** The own brand's values in the period. */
	values: Values;
	/** How many answers in the period await analysis, and the first day they are from. */
	awaitingAnalysis: { answers: number; from: string | null };
	/** The change records whose day lies in the period, newest first. */
	changeRecords: Omit<ChangeRecord, 'inPeriod' | 'inComparison'>[];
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
 * the metrics module, for the period and comparison that the query string
 * chooses, on the day the instant falls on in the organisation's time zone.
 */
export async function workOutOverview(db: Database, asked: OverviewAsked): Promise<Overview> {
	const { choice, timeZone, hasSettings } = await readChoice(db, asked);
	const metrics = await workOutMetrics(db, metricsRequest(asked.organisationId, choice));
	const own = metrics.brands.find((b) => b.own);
	return {
		choice,
		hasSettings,
		timeZone,
		ownBrand: own?.name ?? null,
		ownBrandId: own?.trackedBrandId ?? null,
		comparison: metrics.comparison,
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

/**
 * Gives a page of the answers behind one of the Overview's figures, for the
 * period and filters that the query string chooses, as the figures are
 * worked out for them, so that their number is the figure.
 */
export async function answersBehindOverview(
	db: Database,
	asked: OverviewAsked & FigureAsked & { page: number }
): Promise<AnswersBehind> {
	const { choice } = await readChoice(db, asked);
	const { figure, row, page } = asked;
	return answersBehind(db, { ...metricsRequest(asked.organisationId, choice), figure, row, page });
}

/**
 * What the Overview's query string chooses, on the day the instant falls on
 * in the organisation's time zone, with the time zone and whether the
 * organisation has settings.
 */
async function readChoice(
	db: Database,
	{ organisationId, query, now }: OverviewAsked
): Promise<{ choice: OverviewChoice; timeZone: string; hasSettings: boolean }> {
	const [held] = await db
		.select({ timeZone: organisation.timeZone, scheduled: schedule.organisationId })
		.from(organisation)
		.leftJoin(schedule, eq(schedule.organisationId, organisation.id))
		.where(eq(organisation.id, organisationId));
	const choice = readOverviewAddress(query, {
		today: dayIn(held.timeZone, now),
		firstDayWithAnswers: await firstDayWithAnswers(db, organisationId)
	});
	return { choice, timeZone: held.timeZone, hasSettings: held.scheduled !== null };
}

/** What the metrics are asked for, for what the Overview's address chooses. */
function metricsRequest(organisationId: string, choice: OverviewChoice): MetricsRequest {
	return { organisationId, period: choice.period, comparison: choice.comparison };
}

// The metrics: the share of the answers in a period that hold a hit, worked out
// in the database from the hits, calls and runs whenever they are asked for.
// The `metrics` command, the interface and the exports all take them, the
// answers behind them, the daily counts and the answers counted from here,
// so that they never disagree.
import {
	and,
	asc,
	between,
	count,
	desc,
	eq,
	gte,
	inArray,
	max,
	min,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import {
	analyse,
	type AnalysedAnswer,
	type Position,
	type SourceReference
} from '#lib/analysis/index.ts';
import type { RecordedChange } from '#lib/change-records.ts';
import { dayAfter, dayBefore, daysBefore, daysFrom, type Days } from '#lib/days.ts';
import { recordedChange, recordedChangeColumns } from './change-records.ts';
import type { FinishReason } from './db/collection.schema.ts';
import type { Database, Executor } from './db/index.ts';
import {
	answer,
	call,
	changeRecord,
	domain,
	group,
	grouping,
	hit,
	organisation,
	providerSetting,
	question,
	questionGroup,
	run,
	trackedBrand,
	type QuestionStatus
} from './db/schema.ts';
import { analysisIsCurrent, awaitingAnalysis, readAnalysisSettings } from './hits.ts';
import { newcombe, wilson, type Interval } from './intervals.ts';

/** What the metrics are asked for. */
export interface MetricsRequest {
	organisationId: string;
	/** The period, whose answers the values are worked out over as one window. */
	period: Days;
	/**
	 * What the values are compared with. By default, the fallback: a year
	 * earlier if that window holds an answer counted under the same filters,
	 * else the previous period if that one does, and else none.
	 */
	comparison?: ComparisonKind | 'none';
	/** The providers whose answers count, by name; all when none are given. */
	providers?: string[];
	/**
	 * The groups whose questions' answers count, by name, which is unique across
	 * the organisation's groupings; all when none are given. Groups of the same
	 * grouping are joined with or, and groups of different groupings with and.
	 */
	groups?: string[];
	/** The question whose answers count, by its id; all when none is given. */
	question?: string;
	/** Whether to give the daily values, which the charts draw. */
	daily?: boolean;
}

/** The metrics of an organisation's answers in a period. */
export interface Metrics {
	period: Days;
	/** What the values are compared with. */
	comparison: Comparison;
	/** Whether the window of each kind of comparison holds an answer counted under the same filters. */
	comparisonsHoldAnswers: Record<ComparisonKind, boolean>;
	/** The change records whose day lies in the period or in the comparison, oldest first, each marked with which. */
	changeRecords: ChangeRecord[];
	/**
	 * The own brand's values for all the answers counted in the period. An
	 * organisation with no own brand, and so no answers, has values with no hits.
	 */
	total: Values;
	/** Every tracked brand's values for all the answers counted in the period, in the order of the settings with the own brand first. */
	brands: BrandValues[];
	/** The own brand's values for each question's answers, for each question with answers counted in the period or in the comparison, whatever its status, in the order of the settings. */
	byQuestion: QuestionValues[];
	/** The own brand's values for each provider's answers, for each provider with answers counted in the period or in the comparison, in the order of the settings. */
	byProvider: ProviderValues[];
	/** The models that gave the answers counted in the period, provider by provider in the order of the settings, for each provider with any. */
	models: ProviderModels[];
	/** The own brand's values for each group's answers, grouping by grouping, in the order of the settings. */
	byGroup: GroupingValues[];
	/**
	 * The first day that holds an answer that counts at all, whatever the
	 * period and the filters: one on or after the measurement start whose
	 * analysis is current, as `YYYY-MM-DD`; null when none does.
	 */
	firstDayWithAnswers: string | null;
	/** How many answers in the period await analysis, and so count in no value yet. */
	awaitingAnalysis: number;
	/** The first day in the period that holds an answer awaiting analysis, as `YYYY-MM-DD`; null when none does. */
	firstDayAwaitingAnalysis: string | null;
	/** The organisation's measurement start, as `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
	/** Whether the period begins before the measurement start, so that its first days count in no value. */
	beginsBeforeMeasurementStart: boolean;
	/**
	 * When asked for, the daily values: for every day of the period, oldest
	 * first, the values of the 28 days up to it, with those of the
	 * comparison's day in the same place; null when not asked for.
	 */
	daily: DailyValues[] | null;
}

/**
 * A kind of comparison: a year earlier, the window of the same length that
 * ended 365 days before the period ended, which the interface calls the same
 * dates a year earlier; or the previous period, the window of the same length
 * that ended the day before the period began.
 */
export type ComparisonKind = 'year' | 'previous';

/** What the values are compared with: a kind of comparison and its window, or none. */
export type Comparison = (
	{ kind: ComparisonKind; window: Days } | { kind: 'none'; window: null }
) & {
	/** Whether the fallback chose it, since none was asked for. */
	chosenByFallback: boolean;
};

/** A change record, on its day in the organisation's time zone, which the words module puts into words. */
export type ChangeRecord = RecordedChange & {
	/** As `YYYY-MM-DD`. */
	day: string;
	/** Whether its day lies in the period. */
	inPeriod: boolean;
	/** Whether its day lies in the comparison, which a period of more than 365 days can overlap. */
	inComparison: boolean;
};

/** What a metric counts as a hit of a tracked brand in an answer. */
export type Metric = 'exposure' | 'mention' | 'citation';

/**
 * A tracked brand's values for some answers, all those counted in the period,
 * or one row of a breakdown of them: its exposure rate, the share of the
 * answers that mention or cite it, each answer counted once; its mention rate;
 * and its citation rate.
 */
export interface Values extends Record<Metric, Value> {
	/** The number of answers. */
	basis: number;
}

/** A tracked brand, by its id, with its name and whether it is the own brand. */
export interface TrackedBrand {
	trackedBrandId: string;
	name: string;
	own: boolean;
}

/** A tracked brand's values for all the answers counted in the period. */
export interface BrandValues extends Values, TrackedBrand {}

/** A question, by its id, as the settings hold it now. */
export interface QuestionNow {
	questionId: string;
	text: string;
	/** Whether it is asked, paused or archived, as the settings say now. */
	status: QuestionStatus;
	/** The groups it is in now, at most one of each grouping, in the order of the groupings in the settings. */
	groups: Group[];
}

/** The own brand's values for the answers to one question. */
export interface QuestionValues extends Values, QuestionNow {}

/** A group, by its grouping's name and its own. */
export interface Group {
	grouping: string;
	group: string;
}

export type { QuestionStatus };

/** The own brand's values for one provider's answers. */
export interface ProviderValues extends Values {
	provider: string;
}

/** The models that gave a provider's answers counted in the period. */
export interface ProviderModels {
	provider: string;
	/** In the order they began to answer, those that began on the same day by name. */
	models: AnsweringModel[];
}

/** A model that gave some of the answers counted in the period, with the first and last days it did, as `YYYY-MM-DD`. */
export interface AnsweringModel {
	/** The model that answered, as the provider reported it. */
	model: string;
	first: string;
	last: string;
}

/**
 * The own brand's values broken down by the groups of a grouping: a row for
 * each of its groups, in the order of the settings, and last a row for the
 * answers to questions in no group of it, so that the rows add up to the total.
 * A question counts in its current groups.
 */
export interface GroupingValues {
	grouping: string;
	groups: GroupValues[];
}

/** The own brand's values for the answers to the questions in one group, or with `group` null, in no group of the grouping. */
export interface GroupValues extends Values {
	group: string | null;
}

/**
 * Whether the values rest on answers in the period or in the comparison,
 * which a row of a breakdown must for the Overview's tables, and the
 * figures file, to hold it.
 */
export function restOnAnswers(values: Values): boolean {
	return values.basis > 0 || (values.exposure.comparison?.basis ?? 0) > 0;
}

/** A grouping or group asked for that the organisation does not have. Its message lists those it has. */
export class UnknownGroupError extends Error {}

/**
 * A metric value: the share of some answers in the period that hold a hit,
 * with the value for the same answers in the comparison, and the change
 * between them.
 */
export interface Value extends Share {
	/** The value for the answers in the comparison with the same filters; null without a comparison. */
	comparison: Share | null;
	/**
	 * The change from the comparison's value, the year-on-year or the
	 * period-on-period change; null without a comparison, or where either
	 * window has no answers.
	 */
	change: Change | null;
}

/** The difference between a value and the comparison's. */
export interface Change {
	/** The difference of the rates, as a share from −1 to 1, such as 0.02 for a rate that rose from 2% to 4%. */
	difference: number;
	/** The 95% interval of the difference by Newcombe's hybrid score method, as shares. */
	interval: Interval;
	/** The difference in percentage points, as the Overview shows it, such as 2 for a rate that rose from 2% to 4%. */
	points: number;
	/** The 95% interval of the difference, in percentage points. */
	marginOfError: Interval;
	/** Whether the change is clear, which it is when its interval leaves out zero. */
	clear: boolean;
}

/** The share of some answers that hold a hit. */
export interface Share {
	/** The number of the answers that hold the hit. */
	answersWithHit: number;
	/** The number of answers it rests on. */
	basis: number;
	/** The share, from 0 to 1; null when there are no answers. */
	rate: number | null;
	/** The 95% interval by Wilson's method; null when there are no answers. */
	marginOfError: Interval | null;
}

/**
 * How many days a daily value covers: the day and the 27 before it, which
 * hold four of each day of the week, so that the rhythm of the week does
 * not move the value.
 */
export const daysInADailyWindow = 28;

/**
 * A daily value of each tracked brand on a day of the period, with that of
 * the comparison's day in the same place in its window, so that the
 * comparison's values can be drawn over the period's days.
 */
export interface DailyValues extends DayValues {
	/** The values of the comparison's day in the same place; null without a comparison. */
	comparison: DayValues | null;
}

/** Every tracked brand's values for the answers counted in the 28 days up to a day. */
export interface DayValues {
	/** The day, as `YYYY-MM-DD`, the last of the window. */
	day: string;
	/** The 28 days up to the day, the day included. */
	window: Days;
	/** The number of answers counted in the window. */
	basis: number;
	/** Every tracked brand's shares in the window, in the order of `Metrics.brands`. */
	brands: BrandShares[];
}

/** A tracked brand's share of some answers for each metric. */
export interface BrandShares extends Record<Metric, Share> {
	trackedBrandId: string;
}

/**
 * Works out the organisation's metrics for the period, each with the value
 * for the comparison. An answer belongs to the day of its call's run, in the
 * organisation's time zone. The answers counted are those whose day lies in
 * the period, or in the comparison, on or after the organisation's
 * measurement start, if it has one, and whose analysis is current.
 */
export async function workOutMetrics(db: Database, request: MetricsRequest): Promise<Metrics> {
	const { period } = request;
	const windows: Record<ComparisonKind, Days> = {
		year: aYearEarlier(period),
		previous: thePreviousPeriod(period)
	};

	// In one snapshot, so that the values add up even while the analysis writes.
	return db.transaction(
		async (tx) => {
			const groupings = await groupingsOf(tx, request.organisationId);
			const scope = await scopeOf(tx, request, groupings);
			const comparisonsHoldAnswers: Record<ComparisonKind, boolean> = {
				year: await holdsAnswers(tx, { ...scope, window: windows.year }),
				previous: await holdsAnswers(tx, { ...scope, window: windows.previous })
			};
			const comparison = comparisonAskedFor(request.comparison, windows, comparisonsHoldAnswers);
			const brands = await trackedBrandsOf(tx, scope.organisationId);
			const inProviderOrder = await providerOrderOf(tx, scope.organisationId);
			const own = brands.find((brand) => brand.own);
			// The values of the own brand, or with none, values with no hits.
			const valuesOf = (counts: Counts): Values => brandValuesOf(counts, own?.trackedBrandId);
			// What is counted of a row of a breakdown with no answers in either window.
			const noCounts: Counts = {
				period: noAnswers,
				comparison: comparison.window === null ? null : noAnswers
			};
			const countBy = <Key extends string | null>(breakdown: SQL) =>
				countOf<Key>(tx, scope, comparison.window, breakdown);

			const total = await countBy<string>(sql`select answer_id, '' as key from counted`);
			const byQuestion = await countBy<string>(
				sql`select answer_id, question_id::text as key from counted`
			);
			const byProvider = await countBy<string>(sql`select answer_id, provider as key from counted`);
			// Each grouping by its group, the key null for the answers to questions in none of them.
			const byGroup: GroupingValues[] = [];
			for (const g of groupings) {
				const counts = await countBy<string | null>(
					sql`
						select counted.answer_id, ${questionGroup.groupId} as key
						from counted
						left join ${questionGroup}
							on ${questionGroup.questionId} = counted.question_id
							and ${eq(questionGroup.groupingId, g.id)}
					`
				);
				byGroup.push({
					grouping: g.name,
					groups: [
						...g.groups.map(({ id, name }) => ({
							group: name,
							...valuesOf(counts.get(id) ?? noCounts)
						})),
						{ group: null, ...valuesOf(counts.get(null) ?? noCounts) }
					]
				});
			}
			const [{ awaiting, firstDayAwaiting }] = await tx
				.select({ awaiting: count(), firstDayAwaiting: min(run.day) })
				.from(answer)
				.innerJoin(call, eq(call.id, answer.callId))
				.innerJoin(run, eq(run.id, call.runId))
				.where(and(inScope(scope), awaitingAnalysis()));
			return {
				period,
				comparison,
				comparisonsHoldAnswers,
				changeRecords: await changeRecordsIn(tx, scope.organisationId, period, comparison.window),
				total: valuesOf(total.get('') ?? noCounts),
				brands: brands.map((brand) => ({
					...brand,
					...brandValuesOf(total.get('') ?? noCounts, brand.trackedBrandId)
				})),
				byQuestion: (await questionsOf(tx, scope.organisationId, groupings)).flatMap((q) => {
					const counts = byQuestion.get(q.questionId);
					return counts === undefined ? [] : [{ ...q, ...valuesOf(counts) }];
				}),
				byProvider: inProviderOrder([...byProvider], ([provider]) => provider).map(
					([provider, counts]) => ({ provider, ...valuesOf(counts) })
				),
				models: inProviderOrder(await modelsOf(tx, scope), ({ provider }) => provider),
				byGroup,
				firstDayWithAnswers: await firstDayCounted(tx, scope),
				awaitingAnalysis: awaiting,
				firstDayAwaitingAnalysis: firstDayAwaiting,
				measurementStart: scope.measurementStart,
				beginsBeforeMeasurementStart:
					scope.measurementStart !== null && period.first < scope.measurementStart,
				daily: request.daily ? await dailyValuesOf(tx, scope, comparison.window, brands) : null
			};
		},
		{ isolationLevel: 'repeatable read', accessMode: 'read only' }
	);
}

/**
 * Which answers count: those of the organisation whose day lies in the window,
 * on or after the measurement start, and that pass the filters.
 */
interface Scope {
	organisationId: string;
	window: Days;
	/** None for all. */
	providers: string[];
	/** The ids of the groups asked for, grouping by grouping: an answer counts if its question is in one group of each. None for all. */
	groups: string[][];
	/** The id of the question asked for, or null for all. */
	question: string | null;
	/** The organisation's measurement start, as `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
}

/**
 * Which answers in the period count, as the request asks for them: the
 * figures and the answers behind them take them from here alike.
 */
async function scopeOf(
	tx: Executor,
	request: MetricsRequest,
	groupings: Grouping[]
): Promise<Scope> {
	return {
		organisationId: request.organisationId,
		window: request.period,
		providers: request.providers ?? [],
		groups: groupsAskedFor(groupings, request.groups ?? []),
		question: request.question ?? null,
		measurementStart: await measurementStartOf(tx, request.organisationId)
	};
}

/**
 * The window of the same length that ended 365 days before the period ended.
 * One that would reach back before the year 1, which no day as `YYYY-MM-DD` can
 * name, begins then, and one that would end before it holds that day alone,
 * from which no answer is.
 */
function aYearEarlier(period: Days): Days {
	return { first: daysBefore(period.first, 365), last: daysBefore(period.last, 365) };
}

/**
 * The window of the same length that ended the day before the period began.
 * One that would reach back before the year 1 begins then, and one that would
 * end before it holds that day alone, as a year earlier does.
 */
function thePreviousPeriod(period: Days): Days {
	const last = dayBefore(period.first);
	return { first: daysBefore(last, daysFrom(period.first, period.last) - 1), last };
}

/**
 * The comparison asked for, or with none asked for, the one the fallback
 * chooses: a year earlier if that window holds answers, else the previous
 * period if that one does, and else none.
 */
function comparisonAskedFor(
	asked: ComparisonKind | 'none' | undefined,
	windows: Record<ComparisonKind, Days>,
	holdAnswers: Record<ComparisonKind, boolean>
): Comparison {
	const chosenByFallback = asked === undefined;
	const kind = asked ?? (['year', 'previous'] as const).find((k) => holdAnswers[k]) ?? 'none';
	return kind === 'none'
		? { kind, window: null, chosenByFallback }
		: { kind, window: windows[kind], chosenByFallback };
}

/**
 * The first day that holds an answer of the organisation that counts, on or
 * after its measurement start and with a current analysis, whatever the
 * period and the filters, as `YYYY-MM-DD`; null when none does. The days that
 * a period can be chosen from begin with it, so it is given before any
 * period is, as well as with the metrics.
 */
export async function firstDayWithAnswers(
	db: Database,
	organisationId: string
): Promise<string | null> {
	return db.transaction(
		async (tx) =>
			firstDayCounted(tx, {
				organisationId,
				measurementStart: await measurementStartOf(tx, organisationId)
			}),
		{ isolationLevel: 'repeatable read', accessMode: 'read only' }
	);
}

/**
 * The first day that holds an answer of the organisation that counts, on or
 * after its measurement start and with a current analysis, whatever the
 * window and the filters; null when none does.
 */
async function firstDayCounted(
	tx: Executor,
	{ organisationId, measurementStart }: Pick<Scope, 'organisationId' | 'measurementStart'>
): Promise<string | null> {
	const [{ day }] = await tx
		.select({ day: min(run.day) })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(
			and(
				eq(run.organisationId, organisationId),
				measurementStart === null ? undefined : gte(run.day, measurementStart),
				analysisIsCurrent()
			)
		);
	return day;
}

/** Whether the scope's window holds an answer that counts, one whose analysis is current. */
async function holdsAnswers(tx: Executor, scope: Scope): Promise<boolean> {
	const rows = await tx
		.select({ id: answer.id })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(and(inScope(scope), analysisIsCurrent()))
		.limit(1);
	return rows.length > 0;
}

/** The condition on `answer`, `call` and `run` in a query for the answers in the scope. */
function inScope({
	organisationId,
	window,
	providers,
	groups,
	question,
	measurementStart
}: Scope): SQL {
	return and(
		eq(run.organisationId, organisationId),
		between(run.day, window.first, window.last),
		measurementStart === null ? undefined : gte(run.day, measurementStart),
		providers.length > 0 ? inArray(call.provider, providers) : undefined,
		question === null ? undefined : eq(call.questionId, question),
		...groups.map(
			(ids) =>
				sql`${call.questionId} in (select ${questionGroup.questionId} from ${questionGroup} where ${inArray(questionGroup.groupId, ids)})`
		)
	)!;
}

/** The organisation's change records whose day, in its time zone, lies in the period or in the comparison, oldest first, each marked with which. */
async function changeRecordsIn(
	tx: Executor,
	organisationId: string,
	period: Days,
	comparison: Days | null
): Promise<ChangeRecord[]> {
	const windows = comparison === null ? [period] : [period, comparison];
	const day = sql`(${changeRecord.recordedAt} at time zone ${organisation.timeZone})::date`;
	const records = await tx
		.select({ day: sql<string>`to_char(${day}, 'YYYY-MM-DD')`, ...recordedChangeColumns })
		.from(changeRecord)
		.innerJoin(organisation, eq(organisation.id, changeRecord.organisationId))
		.where(
			and(
				eq(changeRecord.organisationId, organisationId),
				or(...windows.map((w) => between(day, w.first, w.last)))
			)
		)
		// Those made at once by their kind, and then, from 0.4.0, in the order they
		// were made, and before it, by their description.
		.orderBy(
			asc(changeRecord.recordedAt),
			asc(changeRecord.kind),
			asc(changeRecord.description),
			asc(changeRecord.number)
		);
	const lies = (day: string, window: Days | null) =>
		window !== null && window.first <= day && day <= window.last;
	return records.map((r) => ({
		...recordedChange(r),
		day: r.day,
		inPeriod: lies(r.day, period),
		inComparison: lies(r.day, comparison)
	}));
}

/** The organisation's measurement start, or null if it has none. */
async function measurementStartOf(tx: Executor, organisationId: string): Promise<string | null> {
	const [{ measurementStart }] = await tx
		.select({ measurementStart: organisation.measurementStart })
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	return measurementStart;
}

/** The organisation's tracked brands, in the order of the settings with the own brand first. */
function trackedBrandsOf(tx: Executor, organisationId: string): Promise<TrackedBrand[]> {
	return tx
		.select({
			trackedBrandId: trackedBrand.id,
			name: trackedBrand.name,
			own: trackedBrand.own
		})
		.from(trackedBrand)
		.where(eq(trackedBrand.organisationId, organisationId))
		.orderBy(desc(trackedBrand.own), asc(trackedBrand.position));
}

/** Puts things of providers in the order of the settings. */
type ProviderOrder = <T>(things: T[], providerOf: (thing: T) => string) => T[];

/**
 * The organisation's providers' order in the settings, as a function that
 * puts things of providers in it, those of a provider the settings do not
 * name last, by its name.
 */
async function providerOrderOf(tx: Executor, organisationId: string): Promise<ProviderOrder> {
	const positions = new Map(
		(
			await tx
				.select({ provider: providerSetting.provider, position: providerSetting.position })
				.from(providerSetting)
				.where(eq(providerSetting.organisationId, organisationId))
		).map(({ provider, position }) => [provider, position])
	);
	const place = (provider: string) => positions.get(provider) ?? Infinity;
	return (things, providerOf) =>
		[...things].sort((a, b) => {
			const [x, y] = [providerOf(a), providerOf(b)];
			return place(x) - place(y) || (place(x) === Infinity ? x.localeCompare(y) : 0);
		});
}

/**
 * The models that gave the answers counted in the scope's window, by
 * provider, each provider's in the order they began to answer.
 */
async function modelsOf(tx: Executor, scope: Scope): Promise<ProviderModels[]> {
	const rows = await tx
		.select({
			provider: call.provider,
			model: answer.modelThatAnswered,
			first: min(run.day),
			last: max(run.day)
		})
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(and(inScope(scope), analysisIsCurrent()))
		.groupBy(call.provider, answer.modelThatAnswered)
		.orderBy(asc(min(run.day)), asc(answer.modelThatAnswered));
	const byProvider = new Map<string, AnsweringModel[]>();
	for (const { provider, model, first, last } of rows) {
		const models = byProvider.get(provider) ?? [];
		byProvider.set(provider, models);
		// Every answer has a day, so each model the group gives has a first and a last.
		models.push({ model, first: first!, last: last! });
	}
	return [...byProvider].map(([provider, models]) => ({ provider, models }));
}

/**
 * The organisation's questions, whatever their status, each with its text,
 * status and the groups it is in now, in the order of the settings, those of
 * the groupings given in theirs.
 */
async function questionsOf(
	tx: Executor,
	organisationId: string,
	groupings: Grouping[]
): Promise<QuestionNow[]> {
	const questions = await tx
		.select({ questionId: question.id, text: question.text, status: question.status })
		.from(question)
		.where(eq(question.organisationId, organisationId))
		.orderBy(asc(question.position));
	const memberships = await tx
		.select({ questionId: questionGroup.questionId, groupId: questionGroup.groupId })
		.from(questionGroup)
		.innerJoin(question, eq(question.id, questionGroup.questionId))
		.where(eq(question.organisationId, organisationId));
	const groupsOf = (questionId: string) =>
		groupings.flatMap((g) => {
			const membership = memberships.find(
				(m) => m.questionId === questionId && g.groups.some(({ id }) => id === m.groupId)
			);
			const group = g.groups.find(({ id }) => id === membership?.groupId);
			return group === undefined ? [] : [{ grouping: g.name, group: group.name }];
		});
	return questions.map((q) => ({ ...q, groups: groupsOf(q.questionId) }));
}

/** A grouping with its groups. */
interface Grouping {
	id: string;
	name: string;
	groups: { id: string; name: string }[];
}

/** The organisation's groupings, each with its groups, all in the order of the settings. */
async function groupingsOf(tx: Executor, organisationId: string): Promise<Grouping[]> {
	const rows = await tx
		.select({
			groupingId: grouping.id,
			grouping: grouping.name,
			groupId: group.id,
			group: group.name
		})
		.from(group)
		.innerJoin(grouping, eq(grouping.id, group.groupingId))
		.where(eq(grouping.organisationId, organisationId))
		.orderBy(asc(grouping.position), asc(group.position));
	const groupings = new Map<string, Grouping>();
	for (const row of rows) {
		const g = groupings.get(row.groupingId) ?? {
			id: row.groupingId,
			name: row.grouping,
			groups: []
		};
		groupings.set(g.id, g);
		g.groups.push({ id: row.groupId, name: row.group });
	}
	return [...groupings.values()];
}

/**
 * The ids of the groups with these names, grouping by grouping, leaving out the
 * groupings with none of them. A name that is no group's is an error.
 */
function groupsAskedFor(groupings: Grouping[], names: string[]): string[][] {
	const known = groupings
		.flatMap((g) => g.groups.map(({ name }) => name))
		.sort((a, b) => a.localeCompare(b));
	const unknown = names.find((name) => !known.includes(name));
	if (unknown !== undefined) {
		throw new UnknownGroupError(
			`There is no group "${unknown}". ` +
				(known.length === 0
					? 'The organisation has no groups.'
					: `The groups are: ${known.join(', ')}.`)
		);
	}
	return groupings
		.map((g) => g.groups.filter(({ name }) => names.includes(name)).map(({ id }) => id))
		.filter((ids) => ids.length > 0);
}

/** What is counted of some answers in the period, and of the same answers in the comparison, if there is one. */
interface Counts {
	period: WindowCounts;
	comparison: WindowCounts | null;
}

/** What is counted of some answers in one window. */
interface WindowCounts {
	/** The number of answers. */
	basis: number;
	/** The number of the answers that hold the metric's hit of the tracked brand. */
	withHit(metric: Metric, trackedBrandId: string): number;
}

const noAnswers: WindowCounts = { basis: 0, withHit: () => 0 };

/**
 * Counts the answers in the scope whose analysis is current, in its window,
 * the period, and in the comparison's window, if there is one, broken down
 * into rows. The breakdown is a query over `counted`, the answers counted,
 * with the columns `answer_id`, `day`, `provider` and `question_id`, that
 * gives the key of the row, or rows, that each answer is in, as `answer_id`
 * and `key`, of the type `Key`. A row that holds no answer in either window
 * is left out.
 */
async function countOf<Key extends string | null>(
	tx: Executor,
	scope: Scope,
	comparison: Days | null,
	breakdown: SQL
): Promise<Map<Key, Counts>> {
	const inPeriod = await countIn<Key>(tx, scope, breakdown);
	const inComparison =
		comparison === null
			? null
			: await countIn<Key>(tx, { ...scope, window: comparison }, breakdown);
	const keys = new Set([...inPeriod.keys(), ...(inComparison?.keys() ?? [])]);
	return new Map(
		[...keys].map((key) => [
			key,
			{
				period: inPeriod.get(key) ?? noAnswers,
				comparison: inComparison && (inComparison.get(key) ?? noAnswers)
			}
		])
	);
}

/** Counts the answers in the scope's window, broken down as `countOf` does. */
async function countIn<Key extends string | null>(
	tx: Executor,
	scope: Scope,
	breakdown: SQL
): Promise<Map<Key, WindowCounts>> {
	// A row for the basis of each key, with no metric, and one for each metric
	// and tracked brand with a hit in the key's answers. An answer counts once
	// for exposure, whether it mentions the brand, cites it or both.
	const rows = await tx.execute<{
		key: Key;
		metric: Metric | null;
		tracked_brand_id: string | null;
		answers: number;
	}>(sql`
		with counted as (
			select ${answer.id} as answer_id, ${run.day} as day, ${call.provider} as provider,
				${call.questionId} as question_id
			from ${answer}
			join ${call} on ${call.id} = ${answer.callId}
			join ${run} on ${run.id} = ${call.runId}
			where ${and(inScope(scope), analysisIsCurrent())}
		),
		keyed as (${breakdown})
		select key, null as metric, null as tracked_brand_id, count(*)::int as answers
		from keyed
		group by key
		union all
		select keyed.key, ${hit.kind}::text, ${hit.trackedBrandId}, count(distinct keyed.answer_id)::int
		from keyed
		join ${hit} on ${hit.answerId} = keyed.answer_id
		group by keyed.key, ${hit.kind}, ${hit.trackedBrandId}
		union all
		select keyed.key, 'exposure', ${hit.trackedBrandId}, count(distinct keyed.answer_id)::int
		from keyed
		join ${hit} on ${hit.answerId} = keyed.answer_id
		group by keyed.key, ${hit.trackedBrandId}
	`);

	// The hits of each key, by metric and tracked brand, found at once however many keys there are.
	const hits = new Map<Key, Map<string, number>>();
	for (const row of rows.filter((r) => r.metric !== null)) {
		const ofKey = hits.get(row.key) ?? new Map<string, number>();
		hits.set(row.key, ofKey.set(`${row.metric} ${row.tracked_brand_id}`, row.answers));
	}
	const counts = new Map<Key, WindowCounts>();
	for (const row of rows.filter((r) => r.metric === null)) {
		const ofKey = hits.get(row.key);
		counts.set(row.key, {
			basis: row.answers,
			withHit: (metric, trackedBrandId) => ofKey?.get(`${metric} ${trackedBrandId}`) ?? 0
		});
	}
	return counts;
}

/**
 * The daily values in the scope's window, the period, and in the
 * comparison's window, if there is one, paired by their place in the window.
 */
async function dailyValuesOf(
	tx: Executor,
	scope: Scope,
	comparison: Days | null,
	brands: { trackedBrandId: string }[]
): Promise<DailyValues[]> {
	const inPeriod = await dayValuesIn(tx, scope, brands);
	const inComparison =
		comparison === null ? null : await dayValuesIn(tx, { ...scope, window: comparison }, brands);
	return inPeriod.map((values, i) => ({ ...values, comparison: inComparison?.[i] ?? null }));
}

/**
 * The values of the 28 days up to each day of the scope's window, oldest
 * first, for each tracked brand. They come from the answers counted on each
 * day, from 27 days before the window's first day on, summed as the 28 days
 * move a day at a time, rather than from a query for each day.
 */
async function dayValuesIn(
	tx: Executor,
	scope: Scope,
	brands: { trackedBrandId: string }[]
): Promise<DayValues[]> {
	const { first, last } = scope.window;
	const days: string[] = [];
	for (let day = daysBefore(first, daysInADailyWindow - 1); day <= last; day = dayAfter(day)) {
		days.push(day);
	}
	const byDay = await countIn<string>(
		tx,
		{ ...scope, window: { first: days[0], last } },
		sql`select answer_id, to_char(day, 'YYYY-MM-DD') as key from counted`
	);

	// The sums over the 28 days: the basis, and the answers with each metric's hit of each brand.
	const sum = { basis: 0, withHit: new Map<string, number>() };
	const add = (day: string, sign: 1 | -1) => {
		const counts = byDay.get(day);
		if (counts === undefined) return;
		sum.basis += sign * counts.basis;
		for (const { trackedBrandId } of brands) {
			for (const metric of allMetrics) {
				const key = `${metric} ${trackedBrandId}`;
				sum.withHit.set(
					key,
					(sum.withHit.get(key) ?? 0) + sign * counts.withHit(metric, trackedBrandId)
				);
			}
		}
	};
	const values: DayValues[] = [];
	for (const [i, day] of days.entries()) {
		add(day, 1);
		if (i >= daysInADailyWindow) add(days[i - daysInADailyWindow], -1);
		if (day < first) continue;
		const counts: WindowCounts = {
			basis: sum.basis,
			withHit: (metric, trackedBrandId) => sum.withHit.get(`${metric} ${trackedBrandId}`) ?? 0
		};
		values.push({
			day,
			window: { first: days[Math.max(0, i - daysInADailyWindow + 1)], last: day },
			basis: sum.basis,
			brands: brands.map(({ trackedBrandId }) => ({
				trackedBrandId,
				exposure: shareOf(counts, (c) => c.withHit('exposure', trackedBrandId)),
				mention: shareOf(counts, (c) => c.withHit('mention', trackedBrandId)),
				citation: shareOf(counts, (c) => c.withHit('citation', trackedBrandId))
			}))
		});
	}
	return values;
}

/** The metrics, in the order the interface shows them. */
export const allMetrics: readonly Metric[] = ['exposure', 'mention', 'citation'];

/**
 * The tracked brand's values in the counts, in the period and the comparison;
 * with no brand, values with no hits.
 */
function brandValuesOf(counts: Counts, trackedBrandId: string | undefined): Values {
	const valueFor = (metric: Metric) =>
		valueOf(counts, (c) => (trackedBrandId === undefined ? 0 : c.withHit(metric, trackedBrandId)));
	return {
		basis: counts.period.basis,
		exposure: valueFor('exposure'),
		mention: valueFor('mention'),
		citation: valueFor('citation')
	};
}

/**
 * The value of the counts for the answers that `withHit` picks out of them,
 * in the period and the comparison.
 */
function valueOf(counts: Counts, withHit: (counts: WindowCounts) => number): Value {
	const value = shareOf(counts.period, withHit);
	if (counts.comparison === null) return { ...value, comparison: null, change: null };
	const comparison = shareOf(counts.comparison, withHit);
	return { ...value, comparison, change: changeBetween(comparison, value) };
}

/** The share of the counted answers that `withHit` picks out of them. */
function shareOf(counts: WindowCounts, withHit: (counts: WindowCounts) => number): Share {
	const answersWithHit = withHit(counts);
	const { basis } = counts;
	return basis === 0
		? { answersWithHit, basis, rate: null, marginOfError: null }
		: {
				answersWithHit,
				basis,
				rate: answersWithHit / basis,
				marginOfError: wilson(answersWithHit, basis)
			};
}

/** The change from the comparison's value to the value; none when either rests on no answers. */
function changeBetween(comparison: Share, value: Share): Change | null {
	if (value.rate === null || comparison.rate === null) return null;
	const { low, high } = newcombe(
		value.answersWithHit,
		value.basis,
		comparison.answersWithHit,
		comparison.basis
	);
	const difference = value.rate - comparison.rate;
	return {
		difference,
		interval: { low, high },
		points: 100 * difference,
		marginOfError: { low: 100 * low, high: 100 * high },
		clear: low > 0 || high < 0
	};
}

// The answers behind a figure.

/** What the answers behind a figure are asked for: the request of the figures, and which figure. */
export interface AnswersRequest extends MetricsRequest {
	/** The figure: the answers that hold a metric's hit of a tracked brand, or all those of its basis. */
	figure: Figure;
	/** The row of a breakdown that the figure is in; none for a figure of all the answers counted. */
	row?: Row;
	/** The page of the answers, counting from 1. */
	page: number;
	/** How many answers a page holds. */
	perPage: number;
}

/** A figure of the metrics, which counts some of the answers in the period. */
export type Figure =
	/** The answers with a hit: those that hold the metric's hit of the tracked brand. */
	| { metric: Metric; trackedBrandId: string }
	/** The basis: every answer counted. */
	| 'basis';

/**
 * A row of a breakdown of the values: the answers to one question, by its id;
 * a provider's answers, by its name; or the answers to the questions in one
 * group of a grouping, or with `group` null, in none of its groups, each by
 * its name.
 */
export type Row =
	{ question: string } | { provider: string } | Group | { grouping: string; group: null };

/** The answers behind a figure: how many they are, and a page of them. */
export interface AnswersBehind {
	/** The number of the answers, which is the figure itself. */
	count: number;
	/** The page's answers, newest first by their day and the time they were asked. */
	answers: AnswerBehind[];
}

/** An answer behind a figure: an answer counted, with where its hits are in its text. */
export interface AnswerBehind extends AnswerWithHits {
	/** Where its hits, its other web addresses and its email addresses are in its text, for marking. */
	positions: PositionsBehind;
}

/** An answer, with what it was asked with and the hits found in it. */
export interface AnswerWithHits {
	id: string;
	/** The call it answered. */
	callId: string;
	/** Its run's day, in the organisation's time zone, as `YYYY-MM-DD`. */
	day: string;
	askedAt: Date;
	/** The provider's name in the settings, such as `claude`. */
	provider: string;
	modelAskedFor: string;
	modelThatAnswered: string;
	/** The settings it was asked with. */
	settings: {
		effort: string;
		webSearch: boolean;
		/** The country its web search acted from, if one was set. */
		country: string | null;
		/** The longest answer allowed, in tokens. */
		longestAnswer: number;
	};
	/** Why it ended. */
	finishReason: FinishReason;
	/** How its run was started. */
	trigger: 'schedule' | 'hand';
	/** Its question's id. */
	questionId: string;
	/** Its question's text now. */
	question: string;
	/**
	 * The text its call asked, where that is another than its question's text
	 * now, as for an answer from before a correction; null where they are the same.
	 */
	askedAs: string | null;
	text: string;
	/** In the order the provider gave them, each with the address a redirect led to. */
	sourceReferences: SourceReference[];
	/**
	 * Its hits, brand by brand in the order of the settings, with the own brand
	 * first: each brand's mentions, by name variant, and then its citations,
	 * by domain and address.
	 */
	hits: HitBehind[];
}

/**
 * Where the hits of an answer are in its text, and the web addresses and
 * email addresses that are none, as the analysis finds them with the current
 * settings, which give the hits stored for an answer whose analysis is
 * current. Each is a stretch of the text as stored, in UTF-16 code units.
 */
export interface PositionsBehind {
	/** Each mention stored, in the order of the hits, with every place it occurs. */
	mentions: (MentionBehind & { positions: Position[] })[];
	/**
	 * Each web address in the text, in the order of the text, with the
	 * citations it is, of each brand and domain it points to; none for one
	 * that points to no tracked brand's domain.
	 */
	webAddresses: { position: Position; citations: CitationBehind[] }[];
	/** Each email address in the text, in the order of the text: neither a mention nor a citation. */
	emailAddresses: Position[];
}

/** A hit found in an answer: a mention or a citation. */
export type HitBehind = MentionBehind | CitationBehind;

/** The tracked brand of a hit. */
interface HitOf {
	trackedBrandId: string;
	/** The brand's name. */
	brand: string;
	own: boolean;
}

/** A tracked brand named in an answer, in one of its name variants. */
export interface MentionBehind extends HitOf {
	kind: 'mention';
	nameVariant: string;
}

/** An address in an answer that points to one of a tracked brand's domains. */
export interface CitationBehind extends HitOf {
	kind: 'citation';
	domainId: string;
	/** The domain's name, such as `example.com`. */
	domain: string;
	address: string;
}

/**
 * Gives the answers behind one of the figures that `workOutMetrics` gives
 * for the same request: how many they are, which is the figure itself, and a
 * page of them, newest first. They are the answers counted in the period,
 * whose analysis is current, with the hits stored for them.
 */
export async function answersBehind(db: Database, request: AnswersRequest): Promise<AnswersBehind> {
	return db.transaction(
		async (tx) => {
			const groupings = await groupingsOf(tx, request.organisationId);
			const scope = await scopeOf(tx, request, groupings);
			const behind = and(
				inScope(scope),
				analysisIsCurrent(),
				inRow(request.row, groupings),
				holding(request.figure)
			);
			const [{ answers }] = await tx
				.select({ answers: count() })
				.from(answer)
				.innerJoin(call, eq(call.id, answer.callId))
				.innerJoin(run, eq(run.id, call.runId))
				.where(behind);
			const page = await answersWhere(tx, behind)
				// The answers of one moment in the order of their ids, so that the pages never overlap.
				.orderBy(desc(run.day), desc(answer.askedAt), desc(answer.id))
				.limit(request.perPage)
				.offset(Math.max(0, request.page - 1) * request.perPage);
			const positionsOf = await positionFinder(tx, request.organisationId);
			return {
				count: answers,
				answers: (await withHits(tx, page)).map((a) => ({
					...a,
					positions: positionsOf(a, a.hits)
				}))
			};
		},
		{ isolationLevel: 'repeatable read', accessMode: 'read only' }
	);
}

/**
 * The condition on `call` that its answer is in the row, as the breakdowns
 * count it: a question counts in its current groups. A grouping or group that
 * the organisation does not have is an error.
 */
function inRow(row: Row | undefined, groupings: Grouping[]): SQL | undefined {
	if (row === undefined) return undefined;
	if ('question' in row) return eq(call.questionId, row.question);
	if ('provider' in row) return eq(call.provider, row.provider);
	const g = groupings.find(({ name }) => name === row.grouping);
	if (g === undefined) {
		throw new UnknownGroupError(
			`There is no grouping "${row.grouping}". ` +
				(groupings.length === 0
					? 'The organisation has no groupings.'
					: `The groupings are: ${groupings.map(({ name }) => name).join(', ')}.`)
		);
	}
	if (row.group === null) {
		return sql`${call.questionId} not in (select ${questionGroup.questionId} from ${questionGroup} where ${eq(questionGroup.groupingId, g.id)})`;
	}
	const asked = g.groups.find(({ name }) => name === row.group);
	if (asked === undefined) {
		throw new UnknownGroupError(
			`There is no group "${row.group}" in ${g.name}. ` +
				`Its groups are: ${g.groups.map(({ name }) => name).join(', ')}.`
		);
	}
	return sql`${call.questionId} in (select ${questionGroup.questionId} from ${questionGroup} where ${eq(questionGroup.groupId, asked.id)})`;
}

/** The condition on `answer` that it is behind the figure. */
function holding(figure: Figure): SQL | undefined {
	if (figure === 'basis') return undefined;
	const { metric, trackedBrandId } = figure;
	// An answer counts once for exposure, whether it mentions the brand, cites it or both.
	return sql`exists (select from ${hit} where ${and(
		eq(hit.answerId, answer.id),
		eq(hit.trackedBrandId, trackedBrandId),
		metric === 'exposure' ? undefined : eq(hit.kind, metric)
	)})`;
}

/**
 * Gives a function that finds where an answer's hits, web addresses and email
 * addresses are, by running the analysis on it again with the organisation's
 * settings as they are now. The hits it finds are those stored for an answer
 * whose analysis is current, since an import that changes the settings works
 * out every answer's hits again before it commits.
 */
async function positionFinder(
	tx: Executor,
	organisationId: string
): Promise<(answer: AnalysedAnswer, hits: HitBehind[]) => PositionsBehind> {
	const settings = await readAnalysisSettings(tx, organisationId);
	const brands = await tx
		.select({ id: trackedBrand.id, name: trackedBrand.name, own: trackedBrand.own })
		.from(trackedBrand)
		.where(eq(trackedBrand.organisationId, organisationId));
	const domains = new Map(
		(
			await tx
				.select({ id: domain.id, name: domain.name })
				.from(domain)
				.innerJoin(trackedBrand, eq(trackedBrand.id, domain.trackedBrandId))
				.where(eq(trackedBrand.organisationId, organisationId))
		).map((d) => [d.id, d.name])
	);
	const brandOf = (id: string) => {
		const { name, own } = brands.find((b) => b.id === id)!;
		return { trackedBrandId: id, brand: name, own };
	};

	return (answer, hits) => {
		const found = analyse(answer, settings);
		/** Where a hit comes among those stored, which give the order. */
		const placeOf = (found: HitBehind) => {
			const i = hits.findIndex((h) =>
				h.kind === 'mention'
					? found.kind === 'mention' &&
						h.trackedBrandId === found.trackedBrandId &&
						h.nameVariant === found.nameVariant
					: found.kind === 'citation' &&
						h.trackedBrandId === found.trackedBrandId &&
						h.domainId === found.domainId &&
						h.address === found.address
			);
			return i === -1 ? hits.length : i;
		};
		const byPlace = (a: { hit: HitBehind }, b: { hit: HitBehind }) =>
			placeOf(a.hit) - placeOf(b.hit);
		const mentions = found.mentions
			.map(({ trackedBrandId, nameVariant, positions }) => ({
				hit: { kind: 'mention' as const, ...brandOf(trackedBrandId), nameVariant },
				positions
			}))
			.sort(byPlace);
		const citations = found.citations
			.map(({ trackedBrandId, domainId, address, positions }) => ({
				hit: {
					kind: 'citation' as const,
					...brandOf(trackedBrandId),
					domainId,
					domain: domains.get(domainId)!,
					address
				},
				positions
			}))
			.sort(byPlace);
		const same = (p: Position) => (q: Position) => p.start === q.start && p.end === q.end;
		return {
			mentions: mentions.map(({ hit, positions }) => ({ ...hit, positions })),
			webAddresses: found.webAddresses.map((position) => ({
				position,
				citations: citations.filter((c) => c.positions.some(same(position))).map((c) => c.hit)
			})),
			emailAddresses: found.emailAddresses
		};
	};
}

/**
 * The answers where the condition on `answer`, `call` and `run` holds, each
 * with what an answer counted gives but its hits, which `withHits` adds.
 */
function answersWhere(tx: Executor, where: SQL | undefined) {
	return tx
		.select({
			id: answer.id,
			callId: call.id,
			day: run.day,
			askedAt: answer.askedAt,
			provider: call.provider,
			modelAskedFor: answer.modelAskedFor,
			modelThatAnswered: answer.modelThatAnswered,
			effort: answer.effort,
			webSearch: answer.webSearch,
			country: answer.country,
			longestAnswer: answer.longestAnswer,
			finishReason: answer.finishReason,
			trigger: run.trigger,
			questionId: call.questionId,
			question: question.text,
			askedAs: call.questionText,
			text: answer.text,
			sourceReferences: answer.sourceReferences
		})
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.innerJoin(question, eq(question.id, call.questionId))
		.where(where);
}

/**
 * Gives every answer of the organisation's day, counted or not, oldest
 * first, those of one moment in the order of their ids, each with the hits
 * stored for it, read in the transaction given, as a day's delivery reads them.
 */
export async function answersOfDay(
	tx: Executor,
	organisationId: string,
	day: string
): Promise<AnswerWithHits[]> {
	const answers = await answersWhere(
		tx,
		and(eq(run.organisationId, organisationId), eq(run.day, day))
	).orderBy(asc(answer.askedAt), asc(answer.id));
	return withHits(tx, answers);
}

/** The answers that `answersWhere` gives, each with the hits stored for it. */
async function withHits(
	tx: Executor,
	answers: Awaited<ReturnType<typeof answersWhere>>
): Promise<AnswerWithHits[]> {
	const hits = await hitsOf(
		tx,
		answers.map((a) => a.id)
	);
	return answers.map(({ effort, webSearch, country, longestAnswer, askedAs, ...a }) => ({
		...a,
		askedAs: askedAs === a.question ? null : askedAs,
		settings: { effort, webSearch, country, longestAnswer },
		hits: hits.get(a.id) ?? []
	}));
}

/**
 * The hits stored for the answers, by answer: brand by brand, in the order
 * of the settings with the own brand first, each brand's mentions, by name
 * variant, and then its citations, by domain and address, each in the order
 * of the settings too.
 */
async function hitsOf(tx: Executor, answerIds: string[]): Promise<Map<string, HitBehind[]>> {
	const byAnswer = new Map<string, HitBehind[]>();
	if (answerIds.length === 0) return byAnswer;
	const hits = await tx
		.select({
			answerId: hit.answerId,
			kind: hit.kind,
			trackedBrandId: hit.trackedBrandId,
			brand: trackedBrand.name,
			own: trackedBrand.own,
			nameVariant: hit.nameVariant,
			domainId: hit.domainId,
			domain: domain.name,
			address: hit.address
		})
		.from(hit)
		.innerJoin(trackedBrand, eq(trackedBrand.id, hit.trackedBrandId))
		.leftJoin(domain, eq(domain.id, hit.domainId))
		.where(inArray(hit.answerId, answerIds))
		.orderBy(
			desc(trackedBrand.own),
			asc(trackedBrand.position),
			// Mentions first, as the kinds are declared.
			asc(hit.kind),
			// A brand's name variants, which the settings keep sorted, and its domains, in their order.
			asc(hit.nameVariant),
			asc(domain.position),
			asc(hit.address)
		);
	for (const { answerId, kind, nameVariant, domainId, domain: name, address, ...brand } of hits) {
		const of = byAnswer.get(answerId) ?? [];
		byAnswer.set(answerId, of);
		of.push(
			kind === 'mention'
				? { kind, ...brand, nameVariant: nameVariant! }
				: { kind, ...brand, domainId: domainId!, domain: name!, address: address! }
		);
	}
	return byAnswer;
}

// The daily counts.

/** What the daily counts are asked for: what the metrics are, but the comparison and the daily values, which they have no use for. */
export type CountsRequest = Omit<MetricsRequest, 'comparison' | 'daily'>;

/**
 * What the rows of the daily counts and of the answers counted refer to,
 * each list in the order of the settings.
 */
export interface CountedReferences {
	/** Every tracked brand, with the own brand first. */
	trackedBrands: TrackedBrand[];
	/** The organisation's groupings, by name. */
	groupings: string[];
	/** The organisation's questions, whatever their status. */
	questions: QuestionNow[];
}

/**
 * The daily counts of the answers counted in a period, with what their rows
 * refer to. Unlike the values, they add up to any days, providers, questions
 * or groups among them. Every tracked brand has a row of every day, provider
 * and question.
 */
export interface DailyCounts extends CountedReferences {
	/**
	 * The rows, oldest first by day, those of a day provider by provider and
	 * question by question, each with a row of every tracked brand, all in
	 * the order of the settings. They come in pages, each of the rows of up to
	 * `daysInAPage` days with answers, read in a snapshot of its own as it is
	 * asked for, so that they are never all held at once. They can be read once.
	 */
	pages: AsyncIterable<DailyCount[]>;
}

/**
 * The answers counted on a day from a provider to a question, and how many
 * of them hold each metric's hit of a tracked brand.
 */
export interface DailyCount {
	/** As `YYYY-MM-DD`. */
	day: string;
	/** The provider's name in the settings, such as `claude`. */
	provider: string;
	questionId: string;
	trackedBrandId: string;
	/** The number of answers counted. */
	answers: number;
	/** How many of them mention the brand. */
	mentions: number;
	/** How many of them cite the brand. */
	citations: number;
	/** How many of them mention or cite the brand, or both, each counted once. */
	exposures: number;
}

/** The most days with answers whose daily counts a page holds. */
export const daysInAPage = 31;

/** A transaction that reads in one snapshot, so that what it reads adds up even while the analysis writes. */
const snapshot = { isolationLevel: 'repeatable read', accessMode: 'read only' } as const;

/**
 * What the daily counts and the answers counted are read with: which answers
 * count, as the request asks for them, and what their rows refer to.
 */
interface Counting {
	scope: Scope;
	trackedBrands: TrackedBrand[];
	groupings: Grouping[];
	questions: QuestionNow[];
	inProviderOrder: ProviderOrder;
}

/** What the daily counts and the answers counted of the request are read with, as it is now. */
async function countingOf(tx: Executor, request: CountsRequest): Promise<Counting> {
	const groupings = await groupingsOf(tx, request.organisationId);
	return {
		scope: await scopeOf(tx, request, groupings),
		trackedBrands: await trackedBrandsOf(tx, request.organisationId),
		groupings,
		questions: await questionsOf(tx, request.organisationId, groupings),
		inProviderOrder: await providerOrderOf(tx, request.organisationId)
	};
}

/** What the rows of the daily counts or the answers counted refer to. */
function referencesOf({ trackedBrands, groupings, questions }: Counting): CountedReferences {
	return { trackedBrands, groupings: groupings.map(({ name }) => name), questions };
}

/**
 * Gives the organisation's daily counts in the period: for each day,
 * provider and question with answers counted, a row of each tracked brand,
 * also one with no hit, with the number of the answers and how many of them
 * mention, cite and expose the brand. They count the answers that
 * `workOutMetrics` counts for the same request, so that their sums equal its
 * values. What the rows refer to is read at once, and the rows page by page.
 */
export async function dailyCounts(db: Database, request: CountsRequest): Promise<DailyCounts> {
	const counting = await db.transaction((tx) => countingOf(tx, request), snapshot);
	return { ...referencesOf(counting), pages: dailyCountPages(db, counting) };
}

/**
 * Gives every row of the organisation's daily counts in the period, the rows
 * that `dailyCounts` gives, read at once in the transaction given, so that
 * they are of its snapshot, as a day's delivery reads them with what else it
 * holds. They are all held at once, so it suits a short period, such as a day.
 */
export async function allDailyCounts(tx: Executor, request: CountsRequest): Promise<DailyCount[]> {
	const counting = await countingOf(tx, request);
	const rows: DailyCount[] = [];
	for (let from: string | null = counting.scope.window.first; from !== null; ) {
		const page: DailyCountPage = await dailyCountPage(tx, counting, from);
		rows.push(...page.rows);
		from = page.next;
	}
	return rows;
}

/**
 * The daily counts' rows in the scope's window, a page at a time, each page
 * counted in a snapshot of its own.
 */
async function* dailyCountPages(db: Database, counting: Counting): AsyncGenerator<DailyCount[]> {
	for (let from: string | null = counting.scope.window.first; from !== null; ) {
		const start: string = from;
		const page: DailyCountPage = await db.transaction(
			(tx) => dailyCountPage(tx, counting, start),
			snapshot
		);
		if (page.rows.length > 0) yield page.rows;
		from = page.next;
	}
}

/** A page of the daily counts' rows, with the day that the next page goes on from, or null where none follows. */
interface DailyCountPage {
	rows: DailyCount[];
	next: string | null;
}

/**
 * The rows of the next `daysInAPage` days with answers counted in the
 * scope's window, from the day given, with the day after them where the page
 * is full, from which the next page goes on.
 */
async function dailyCountPage(
	tx: Executor,
	{ scope, trackedBrands, questions, inProviderOrder }: Counting,
	from: string
): Promise<DailyCountPage> {
	const days = await tx
		.selectDistinct({ day: run.day })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(
			and(
				inScope({ ...scope, window: { first: from, last: scope.window.last } }),
				analysisIsCurrent()
			)
		)
		.orderBy(asc(run.day))
		.limit(daysInAPage);
	if (days.length === 0) return { rows: [], next: null };
	const last = days.at(-1)!.day;
	// Each day, provider and question with answers counted, as one key.
	const counts = await countIn<string>(
		tx,
		{ ...scope, window: { first: from, last } },
		sql`select answer_id, json_build_array(to_char(day, 'YYYY-MM-DD'), provider, question_id)::text as key from counted`
	);
	const places = new Map(questions.map(({ questionId }, place) => [questionId, place]));
	const questionPlace = (id: string) => places.get(id) ?? Infinity;
	const keys = [...counts.keys()].map((key) => {
		const [day, provider, questionId] = JSON.parse(key) as string[];
		return { key, day, provider, questionId };
	});
	// By question, then by provider and then by day, each sort keeping the order of the one before.
	const ordered = inProviderOrder(
		keys.sort((a, b) => questionPlace(a.questionId) - questionPlace(b.questionId)),
		({ provider }) => provider
	).sort((a, b) => a.day.localeCompare(b.day));
	const rows = ordered.flatMap(({ key, day, provider, questionId }) => {
		const counted = counts.get(key)!;
		return trackedBrands.map(({ trackedBrandId }) => ({
			day,
			provider,
			questionId,
			trackedBrandId,
			answers: counted.basis,
			mentions: counted.withHit('mention', trackedBrandId),
			citations: counted.withHit('citation', trackedBrandId),
			exposures: counted.withHit('exposure', trackedBrandId)
		}));
	});
	const full = days.length === daysInAPage && last < scope.window.last;
	return { rows, next: full ? dayAfter(last) : null };
}

// The answers counted.

/** Every answer counted in a period, with what its rows refer to. */
export interface AnswersCounted extends CountedReferences {
	/**
	 * The answers, oldest first by day and time, those of one moment in the
	 * order of their ids. They come in pages of up to `answersInAPage`, each
	 * read in a snapshot of its own as it is asked for, so that they are never
	 * all held at once. They can be read once.
	 */
	pages: AsyncIterable<AnswerWithHits[]>;
}

/** The most answers a page of the answers counted holds. */
export const answersInAPage = 200;

/**
 * Gives every answer of the organisation's counted in the period, with the
 * hits stored for it: the answers that `workOutMetrics` counts for the same
 * request, so that there are as many as its basis. What they refer to is read
 * at once, and the answers page by page.
 */
export async function answersCounted(
	db: Database,
	request: CountsRequest
): Promise<AnswersCounted> {
	const counting = await db.transaction((tx) => countingOf(tx, request), snapshot);
	return { ...referencesOf(counting), pages: answerPages(db, counting.scope) };
}

/**
 * The answers counted in the scope's window, a page at a time: the next
 * `answersInAPage` answers after the last one given, each page read in a
 * snapshot of its own.
 */
async function* answerPages(db: Database, scope: Scope): AsyncGenerator<AnswerWithHits[]> {
	let last: string | null = null;
	for (;;) {
		const after = last;
		const page: AnswerWithHits[] = await db.transaction(
			async (tx) => {
				const answers = await answersWhere(
					tx,
					and(
						inScope(scope),
						analysisIsCurrent(),
						after === null ? undefined : comesAfter(tx, after)
					)
				)
					.orderBy(asc(run.day), asc(answer.askedAt), asc(answer.id))
					.limit(answersInAPage);
				return withHits(tx, answers);
			},
			{ isolationLevel: 'repeatable read', accessMode: 'read only' }
		);
		if (page.length > 0) yield page;
		if (page.length < answersInAPage) return;
		last = page.at(-1)!.id;
	}
}

/**
 * The condition on `answer` and `run` that the answer comes after the one
 * with the id, by day, time and id, as the answers counted are ordered.
 */
function comesAfter(tx: Executor, id: string): SQL {
	const [lastAnswer, lastCall, lastRun] = [
		alias(answer, 'last_answer'),
		alias(call, 'last_call'),
		alias(run, 'last_run')
	];
	const last = tx
		.select({ day: lastRun.day, askedAt: lastAnswer.askedAt, id: lastAnswer.id })
		.from(lastAnswer)
		.innerJoin(lastCall, eq(lastCall.id, lastAnswer.callId))
		.innerJoin(lastRun, eq(lastRun.id, lastCall.runId))
		.where(eq(lastAnswer.id, id));
	return sql`(${run.day}, ${answer.askedAt}, ${answer.id}) > (${last})`;
}

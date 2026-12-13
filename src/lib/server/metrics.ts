// The metrics: the share of the answers in a window that hold a hit, worked out
// in the database from the hits, calls and runs whenever they are asked for.
// The `metrics` command, and later the interface, the report and the exports,
// all take them from here, so that they never disagree.
import { and, asc, between, count, desc, eq, gte, inArray, or, sql, type SQL } from 'drizzle-orm';
import { daysBefore } from './clock.ts';
import type { Database, Executor } from './db/index.ts';
import {
	answer,
	call,
	changeRecord,
	group,
	grouping,
	hit,
	organisation,
	questionGroup,
	run,
	trackedBrand,
	type ChangeKind
} from './db/schema.ts';
import { analysisIsCurrent, awaitingAnalysis } from './hits.ts';
import { newcombe, wilson, type Interval } from './intervals.ts';

/** How many days a window holds unless another length is asked for. */
export const defaultWindowLength = 28;

/** What the metrics are asked for. */
export interface MetricsRequest {
	organisationId: string;
	/** The window's last day, as `YYYY-MM-DD`, in the organisation's time zone. */
	day: string;
	/** How many days the window holds; 28 unless given. */
	windowLength?: number;
	/** The providers whose answers count, by name; all when none are given. */
	providers?: string[];
	/**
	 * The groups whose questions' answers count, by name, which is unique across
	 * the organisation's groupings; all when none are given. Groups of the same
	 * grouping are joined with or, and groups of different groupings with and.
	 */
	groups?: string[];
}

/** The metrics of an organisation's answers in a window. */
export interface Metrics {
	window: Window;
	/** The window of the same length that ended 365 days before the window. */
	windowAYearEarlier: Window;
	/** The change records whose day lies in the window or in the window a year earlier, oldest first. */
	changeRecords: ChangeRecord[];
	/**
	 * The own brand's values for all the answers counted in the window. An
	 * organisation with no own brand, and so no answers, has values with no hits.
	 */
	total: Values;
	/** Every tracked brand's values for all the answers counted in the window, in the order of the settings with the own brand first. */
	brands: BrandValues[];
	/** The own brand's values for each provider's answers, for each provider with answers counted in the window or in the window a year earlier, in the order of their names. */
	byProvider: ProviderValues[];
	/** The own brand's values for each group's answers, grouping by grouping, in the order of their names. */
	byGroup: GroupingValues[];
	/** How many answers in the window await analysis, and so count in no value yet. */
	awaitingAnalysis: number;
	/** The organisation's measurement start, as `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
	/** Whether the window begins before the measurement start, so that its first days count in no value. */
	beginsBeforeMeasurementStart: boolean;
}

/** A window, by its first and last days, as `YYYY-MM-DD`. */
export interface Window {
	first: string;
	last: string;
}

/** A change record, on its day in the organisation's time zone. */
export interface ChangeRecord {
	/** As `YYYY-MM-DD`. */
	day: string;
	kind: ChangeKind;
	description: string;
}

/** What a metric counts as a hit of a tracked brand in an answer. */
export type Metric = 'exposure' | 'mention' | 'citation';

/**
 * A tracked brand's values for some answers, all those counted in the window,
 * or one row of a breakdown of them: its exposure rate, the share of the
 * answers that mention or cite it, each answer counted once; its mention rate;
 * and its citation rate.
 */
export interface Values extends Record<Metric, Value> {
	/** The number of answers. */
	basis: number;
}

/** A tracked brand's values for all the answers counted in the window. */
export interface BrandValues extends Values {
	trackedBrandId: string;
	name: string;
	own: boolean;
}

/** The own brand's values for one provider's answers. */
export interface ProviderValues extends Values {
	provider: string;
}

/**
 * The own brand's values broken down by the groups of a grouping: a row for
 * each of its groups, in the order of their names, and last a row for the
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

/** A group asked for that the organisation does not have. Its message lists the groups it has. */
export class UnknownGroupError extends Error {}

/**
 * A metric value: the share of some answers in the window that hold a hit,
 * with the value for the same answers in the window a year earlier, and the
 * year-on-year change between them.
 */
export interface Value extends Share {
	/** The value for the answers in the window a year earlier with the same filters. */
	yearEarlier: Share;
	/** The year-on-year change; null when either window has no answers. */
	yearOnYearChange: YearOnYearChange | null;
}

/** The difference between a value and the value a year earlier. */
export interface YearOnYearChange {
	/** The difference in percentage points, such as 2 for a rate that rose from 2% to 4%. */
	points: number;
	/** The 95% interval of the difference by Newcombe's hybrid score method, in percentage points. */
	marginOfError: Interval;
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
 * Works out the organisation's metrics for the window that ends with the day,
 * each with the value for the window of the same length that ended 365 days
 * earlier. An answer belongs to the day of its call's run, in the
 * organisation's time zone. The answers counted are those whose day lies in
 * the window, or in the window a year earlier, on or after the organisation's
 * measurement start, if it has one, and whose analysis is current.
 */
export async function workOutMetrics(db: Database, request: MetricsRequest): Promise<Metrics> {
	const window = windowEnding(request.day, request.windowLength ?? defaultWindowLength);
	const windowAYearEarlier = aYearEarlier(window);

	// In one snapshot, so that the values add up even while the analysis writes.
	return db.transaction(
		async (tx) => {
			const groupings = await groupingsOf(tx, request.organisationId);
			const scope: Scope = {
				organisationId: request.organisationId,
				window,
				providers: request.providers ?? [],
				groups: groupsAskedFor(groupings, request.groups ?? []),
				measurementStart: await measurementStartOf(tx, request.organisationId)
			};
			const brands = await trackedBrandsOf(tx, scope.organisationId);
			const own = brands.find((c) => c.own);
			// The values of the own brand, or with none, values with no hits.
			const valuesOf = (counts: Counts): Values => brandValuesOf(counts, own?.trackedBrandId);

			const total = await countBy<string>(tx, scope, sql`select answer_id, '' as key from counted`);
			const byProvider = await countBy<string>(
				tx,
				scope,
				sql`select answer_id, provider as key from counted`
			);
			// Each grouping by its group, the key null for the answers to questions in none of them.
			const byGroup: GroupingValues[] = [];
			for (const g of groupings) {
				const counts = await countBy<string | null>(
					tx,
					scope,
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
			const [{ awaiting }] = await tx
				.select({ awaiting: count() })
				.from(answer)
				.innerJoin(call, eq(call.id, answer.callId))
				.innerJoin(run, eq(run.id, call.runId))
				.where(and(inScope(scope), awaitingAnalysis()));
			return {
				window,
				windowAYearEarlier,
				changeRecords: await changeRecordsIn(tx, scope.organisationId, [
					window,
					windowAYearEarlier
				]),
				total: valuesOf(total.get('') ?? noCounts),
				brands: brands.map((brand) => ({
					...brand,
					...brandValuesOf(total.get('') ?? noCounts, brand.trackedBrandId)
				})),
				byProvider: [...byProvider]
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([provider, counts]) => ({ provider, ...valuesOf(counts) })),
				byGroup,
				awaitingAnalysis: awaiting,
				measurementStart: scope.measurementStart,
				beginsBeforeMeasurementStart:
					scope.measurementStart !== null && window.first < scope.measurementStart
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
	window: Window;
	/** None for all. */
	providers: string[];
	/** The ids of the groups asked for, grouping by grouping: an answer counts if its question is in one group of each. None for all. */
	groups: string[][];
	/** The organisation's measurement start, as `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
}

/**
 * The window of the length that ends with the day. One that would reach back
 * before the year 1, which no day as `YYYY-MM-DD` can name, begins then.
 */
function windowEnding(day: string, length: number): Window {
	return { first: daysBefore(day, length - 1), last: day };
}

/**
 * The window of the same length that ended 365 days before the window. One
 * that would reach back before the year 1 begins then, as the window does, and
 * one that would end before it holds that day alone, from which no answer is.
 */
function aYearEarlier(window: Window): Window {
	return { first: daysBefore(window.first, 365), last: daysBefore(window.last, 365) };
}

/** The condition on `answer`, `call` and `run` in a query for the answers in the scope. */
function inScope({ organisationId, window, providers, groups, measurementStart }: Scope): SQL {
	return and(
		eq(run.organisationId, organisationId),
		between(run.day, window.first, window.last),
		measurementStart === null ? undefined : gte(run.day, measurementStart),
		providers.length > 0 ? inArray(call.provider, providers) : undefined,
		...groups.map(
			(ids) =>
				sql`${call.questionId} in (select ${questionGroup.questionId} from ${questionGroup} where ${inArray(questionGroup.groupId, ids)})`
		)
	)!;
}

/** The organisation's change records whose day, in its time zone, lies in one of the windows, oldest first. */
function changeRecordsIn(tx: Executor, organisationId: string, windows: Window[]) {
	const day = sql`(${changeRecord.recordedAt} at time zone ${organisation.timeZone})::date`;
	return tx
		.select({
			day: sql<string>`to_char(${day}, 'YYYY-MM-DD')`,
			kind: changeRecord.kind,
			description: changeRecord.description
		})
		.from(changeRecord)
		.innerJoin(organisation, eq(organisation.id, changeRecord.organisationId))
		.where(
			and(
				eq(changeRecord.organisationId, organisationId),
				or(...windows.map((w) => between(day, w.first, w.last)))
			)
		)
		.orderBy(asc(changeRecord.recordedAt), asc(changeRecord.kind), asc(changeRecord.description));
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
function trackedBrandsOf(tx: Executor, organisationId: string) {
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

/** A grouping with its groups. */
interface Grouping {
	id: string;
	name: string;
	groups: { id: string; name: string }[];
}

/** The organisation's groupings, each with its groups, all in the order of their names. */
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
		.where(eq(grouping.organisationId, organisationId));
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
	const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
	return [...groupings.values()].sort(byName).map((g) => ({ ...g, groups: g.groups.sort(byName) }));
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

/** What is counted of some answers in the window, and of the same answers in the window a year earlier. */
interface Counts {
	window: WindowCounts;
	yearEarlier: WindowCounts;
}

/** What is counted of some answers in one window. */
interface WindowCounts {
	/** The number of answers. */
	basis: number;
	/** The number of the answers that hold the metric's hit of the tracked brand. */
	withHit(metric: Metric, trackedBrandId: string): number;
}

const noAnswers: WindowCounts = { basis: 0, withHit: () => 0 };
const noCounts: Counts = { window: noAnswers, yearEarlier: noAnswers };

/**
 * Counts the answers in the scope whose analysis is current, in the window and
 * in the window a year earlier, broken down into rows. The breakdown is a
 * query over `counted`, the answers counted, with the columns `answer_id`,
 * `provider` and `question_id`, that gives the key of the row, or rows, that
 * each answer is in, as `answer_id` and `key`, of the type `Key`. A row that
 * holds no answer in either window is left out.
 */
async function countBy<Key extends string | null>(
	tx: Executor,
	scope: Scope,
	breakdown: SQL
): Promise<Map<Key, Counts>> {
	const inWindow = await countIn<Key>(tx, scope, breakdown);
	const yearEarlier = await countIn<Key>(
		tx,
		{ ...scope, window: aYearEarlier(scope.window) },
		breakdown
	);
	const keys = new Set([...inWindow.keys(), ...yearEarlier.keys()]);
	return new Map(
		[...keys].map((key) => [
			key,
			{ window: inWindow.get(key) ?? noAnswers, yearEarlier: yearEarlier.get(key) ?? noAnswers }
		])
	);
}

/** Counts the answers in the scope's window, broken down as `countBy` does. */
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
			select ${answer.id} as answer_id, ${call.provider} as provider, ${call.questionId} as question_id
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

	const counts = new Map<Key, WindowCounts>();
	for (const row of rows.filter((r) => r.metric === null)) {
		const hits = rows.filter((r) => r.key === row.key && r.metric !== null);
		counts.set(row.key, {
			basis: row.answers,
			withHit: (metric, trackedBrandId) =>
				hits.find((r) => r.metric === metric && r.tracked_brand_id === trackedBrandId)?.answers ?? 0
		});
	}
	return counts;
}

/**
 * The tracked brand's values in the counts, in the window and a year earlier;
 * with no brand, values with no hits.
 */
function brandValuesOf(counts: Counts, trackedBrandId: string | undefined): Values {
	const valueFor = (metric: Metric) =>
		valueOf(counts, (c) => (trackedBrandId === undefined ? 0 : c.withHit(metric, trackedBrandId)));
	return {
		basis: counts.window.basis,
		exposure: valueFor('exposure'),
		mention: valueFor('mention'),
		citation: valueFor('citation')
	};
}

/**
 * The value of the counts for the answers that `withHit` picks out of them,
 * in the window and a year earlier.
 */
function valueOf(counts: Counts, withHit: (counts: WindowCounts) => number): Value {
	const value = shareOf(counts.window, withHit);
	const yearEarlier = shareOf(counts.yearEarlier, withHit);
	return { ...value, yearEarlier, yearOnYearChange: changeBetween(yearEarlier, value) };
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

/** The year-on-year change from the value a year earlier to the value; none when either rests on no answers. */
function changeBetween(yearEarlier: Share, value: Share): YearOnYearChange | null {
	if (value.rate === null || yearEarlier.rate === null) return null;
	const { low, high } = newcombe(
		value.answersWithHit,
		value.basis,
		yearEarlier.answersWithHit,
		yearEarlier.basis
	);
	return {
		points: 100 * (value.rate - yearEarlier.rate),
		marginOfError: { low: 100 * low, high: 100 * high }
	};
}

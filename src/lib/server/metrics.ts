// The metrics: the share of the answers in a window that hold a hit, worked out
// in the database from the hits, calls and runs whenever they are asked for.
// The `metrics` command, and later the interface, the report and the exports,
// all take them from here, so that they never disagree.
import { and, asc, between, count, eq, gte, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { Database, Executor } from './db/index.ts';
import {
	answer,
	call,
	changeRecord,
	group,
	grouping,
	hit,
	hitKind,
	organisation,
	questionGroup,
	run,
	trackedCompany,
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
	/** The window's first and last days, as `YYYY-MM-DD`. */
	window: { first: string; last: string };
	/** The first and last days of the window of the same length that ended 365 days before the window. */
	windowAYearEarlier: { first: string; last: string };
	/** The change records whose day lies in the window or in the window a year earlier, oldest first. */
	changeRecords: ChangeRecord[];
	/** The values of all the answers counted in the window. */
	total: Values;
	/** The values of each provider's answers, for each provider with answers counted in the window or in the window a year earlier, in the order of their names. */
	byProvider: ProviderValues[];
	/** The values of each group's answers, grouping by grouping, in the order of their names. */
	byGroup: GroupingValues[];
	/** How many answers in the window await analysis, and so count in no value yet. */
	awaitingAnalysis: number;
	/** The organisation's measurement start, as `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
	/** Whether the window begins before the measurement start, so that its first days count in no value. */
	beginsBeforeMeasurementStart: boolean;
}

/** A change record, on its day in the organisation's time zone. */
export interface ChangeRecord {
	/** As `YYYY-MM-DD`. */
	day: string;
	kind: ChangeKind;
	description: string;
}

/** The values of some answers: all those counted in the window, or one row of a breakdown of them. */
export interface Values {
	/** The number of answers. */
	basis: number;
	/** The mention rate of every tracked company, the own company among them, in the order of their names. */
	mentionRates: CompanyValue[];
	/** The own company's citation rate. */
	citationRate: Value;
}

/** The values of one provider's answers. */
export interface ProviderValues extends Values {
	provider: string;
}

/**
 * The values of the answers broken down by the groups of a grouping: a row for
 * each of its groups, in the order of their names, and last a row for the
 * answers to questions in no group of it, so that the rows add up to the total.
 * A question counts in its current groups.
 */
export interface GroupingValues {
	grouping: string;
	groups: GroupValues[];
}

/** The values of the answers to the questions in one group, or with `group` null, in no group of the grouping. */
export interface GroupValues extends Values {
	group: string | null;
}

/** A group asked for that the organisation does not have. Its message lists the groups it has. */
export class UnknownGroupError extends Error {}

/** A value for one tracked company. */
export interface CompanyValue extends Value {
	trackedCompanyId: string;
	name: string;
	own: boolean;
}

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
			const companies = await trackedCompaniesOf(tx, scope.organisationId);
			const own = companies.find((c) => c.own);
			const valuesOf = (counts: Counts): Values => ({
				basis: counts.window.basis,
				mentionRates: companies.map((company) => ({
					...company,
					...valueOf(counts, (c) => c.withHit('mention', company.trackedCompanyId))
				})),
				citationRate: valueOf(counts, (c) =>
					own ? c.withHit('citation', own.trackedCompanyId) : 0
				)
			});

			const total = await countBy(tx, scope, sql`select answer_id, '' as key from counted`);
			const byProvider = await countBy(
				tx,
				scope,
				sql`select answer_id, provider as key from counted`
			);
			const byGroup = await countBy(
				tx,
				scope,
				sql`
					select counted.answer_id,
						${grouping.id}::text || ' ' || coalesce(${questionGroup.groupId}::text, '') as key
					from counted
					join ${grouping} on ${eq(grouping.organisationId, scope.organisationId)}
					left join ${questionGroup}
						on ${questionGroup.questionId} = counted.question_id
						and ${questionGroup.groupingId} = ${grouping.id}
				`
			);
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
				byProvider: [...byProvider]
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([provider, counts]) => ({ provider, ...valuesOf(counts) })),
				byGroup: groupings.map((g) => ({
					grouping: g.name,
					groups: [
						...g.groups.map((r) => ({
							group: r.name,
							...valuesOf(byGroup.get(`${g.id} ${r.id}`) ?? noCounts)
						})),
						{ group: null, ...valuesOf(byGroup.get(`${g.id} `) ?? noCounts) }
					]
				})),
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
	window: { first: string; last: string };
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
function windowEnding(day: string, length: number): Scope['window'] {
	return { first: daysBefore(day, length - 1), last: day };
}

/**
 * The window of the same length that ended 365 days before the window. One
 * that would reach back before the year 1 begins then, as the window does, and
 * one that would end before it holds that day alone, from which no answer is.
 */
function aYearEarlier(window: Scope['window']): Scope['window'] {
	return { first: daysBefore(window.first, 365), last: daysBefore(window.last, 365) };
}

/** The day that many days before the day, both as `YYYY-MM-DD`; at the earliest the first day of the year 1. */
function daysBefore(day: string, days: number): string {
	const time = Math.max(
		Date.parse(`${day}T00:00:00Z`) - days * 24 * 60 * 60_000,
		Date.parse('0001-01-01T00:00:00Z')
	);
	return new Date(time).toISOString().slice(0, 10);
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
function changeRecordsIn(tx: Executor, organisationId: string, windows: Scope['window'][]) {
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

/** The organisation's tracked companies, in the order of their names. */
function trackedCompaniesOf(tx: Executor, organisationId: string) {
	return tx
		.select({
			trackedCompanyId: trackedCompany.id,
			name: trackedCompany.name,
			own: trackedCompany.own
		})
		.from(trackedCompany)
		.where(eq(trackedCompany.organisationId, organisationId))
		.orderBy(asc(trackedCompany.name));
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
		.flatMap((g) => g.groups.map((r) => r.name))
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
		.map((g) => g.groups.filter((r) => names.includes(r.name)).map((r) => r.id))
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
	/** The number of the answers that hold a hit of the kind for the tracked company. */
	withHit(kind: HitKind, trackedCompanyId: string): number;
}

type HitKind = (typeof hitKind.enumValues)[number];

const noAnswers: WindowCounts = { basis: 0, withHit: () => 0 };
const noCounts: Counts = { window: noAnswers, yearEarlier: noAnswers };

/**
 * Counts the answers in the scope whose analysis is current, in the window and
 * in the window a year earlier, broken down into rows. The breakdown is a
 * query over `counted`, the answers counted, with the columns `answer_id`,
 * `provider` and `question_id`, that gives the key of the row, or rows, that
 * each answer is in, as `answer_id` and `key`. A row that holds no answer in
 * either window is left out.
 */
async function countBy(tx: Executor, scope: Scope, breakdown: SQL): Promise<Map<string, Counts>> {
	const inWindow = await countIn(tx, scope, breakdown);
	const yearEarlier = await countIn(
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
async function countIn(
	tx: Executor,
	scope: Scope,
	breakdown: SQL
): Promise<Map<string, WindowCounts>> {
	const rows = await tx.execute<{
		key: string;
		kind: HitKind | null;
		tracked_company_id: string | null;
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
		select key, null as kind, null as tracked_company_id, count(*)::int as answers
		from keyed
		group by key
		union all
		select keyed.key, ${hit.kind}, ${hit.trackedCompanyId}, count(distinct keyed.answer_id)::int
		from keyed
		join ${hit} on ${hit.answerId} = keyed.answer_id
		group by keyed.key, ${hit.kind}, ${hit.trackedCompanyId}
	`);

	const counts = new Map<string, WindowCounts>();
	for (const row of rows.filter((r) => r.kind === null)) {
		const withHit = new Map(
			rows
				.filter((r) => r.key === row.key && r.kind !== null)
				.map((r) => [`${r.kind} ${r.tracked_company_id}`, r.answers])
		);
		counts.set(row.key, {
			basis: row.answers,
			withHit: (kind, trackedCompanyId) => withHit.get(`${kind} ${trackedCompanyId}`) ?? 0
		});
	}
	return counts;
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

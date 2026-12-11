// The metrics: the share of the answers in a window that hold a hit, worked out
// in the database from the hits, calls and runs whenever they are asked for.
// The `metrics` command, and later the interface, the report and the exports,
// all take them from here, so that they never disagree.
import { and, asc, between, count, eq, gte, inArray, sql, type SQL } from 'drizzle-orm';
import type { Database, Executor } from './db/index.ts';
import { answer, call, hit, hitKind, organisation, run, trackedCompany } from './db/schema.ts';
import { analysisIsCurrent, awaitingAnalysis } from './hits.ts';
import { wilson, type Interval } from './intervals.ts';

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
}

/** The metrics of an organisation's answers in a window. */
export interface Metrics {
	/** The window's first and last days, as `YYYY-MM-DD`. */
	window: { first: string; last: string };
	/** The values of all the answers counted in the window. */
	total: Values;
	/** The values of each provider's answers, for each provider with answers counted in the window, in the order of their names. */
	byProvider: ProviderValues[];
	/** How many answers in the window await analysis, and so count in no value yet. */
	awaitingAnalysis: number;
	/** The organisation's measurement start, as `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
	/** Whether the window begins before the measurement start, so that its first days count in no value. */
	beginsBeforeMeasurementStart: boolean;
}

/** The values of some answers: all those counted in the window, or one row of a breakdown of them. */
export interface Values {
	/** The number of answers. */
	basis: number;
	/** The mention rate of every tracked company, the own company among them, in the order of their names. */
	mentionRates: CompanyValue[];
}

/** The values of one provider's answers. */
export interface ProviderValues extends Values {
	provider: string;
}

/** A value for one tracked company. */
export interface CompanyValue extends Value {
	trackedCompanyId: string;
	name: string;
	own: boolean;
}

/** A metric value: the share of some answers that hold a hit. */
export interface Value {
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
 * Works out the organisation's metrics for the window that ends with the day.
 * An answer belongs to the day of its call's run, in the organisation's time
 * zone. The answers counted are those whose day lies in the window, on or
 * after the organisation's measurement start, if it has one, and whose
 * analysis is current.
 */
export async function workOutMetrics(db: Database, request: MetricsRequest): Promise<Metrics> {
	const window = windowEnding(request.day, request.windowLength ?? defaultWindowLength);

	// In one snapshot, so that the values add up even while the analysis writes.
	return db.transaction(
		async (tx) => {
			const scope: Scope = {
				organisationId: request.organisationId,
				window,
				providers: request.providers ?? [],
				measurementStart: await measurementStartOf(tx, request.organisationId)
			};
			const companies = await trackedCompaniesOf(tx, scope.organisationId);
			const valuesOf = (counts: Counts): Values => ({
				basis: counts.basis,
				mentionRates: companies.map((company) => ({
					...company,
					...valueOf(counts, (c) => c.withHit('mention', company.trackedCompanyId))
				}))
			});

			const total = await countBy(tx, scope, sql`select answer_id, '' as key from counted`);
			const byProvider = await countBy(
				tx,
				scope,
				sql`select answer_id, provider as key from counted`
			);
			const [{ awaiting }] = await tx
				.select({ awaiting: count() })
				.from(answer)
				.innerJoin(call, eq(call.id, answer.callId))
				.innerJoin(run, eq(run.id, call.runId))
				.where(and(inScope(scope), awaitingAnalysis()));
			return {
				window,
				total: valuesOf(total.get('') ?? noCounts),
				byProvider: [...byProvider]
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([provider, counts]) => ({ provider, ...valuesOf(counts) })),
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
	/** The organisation's measurement start, as `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
}

/**
 * The window of the length that ends with the day. One that would reach back
 * before the year 1, which no day as `YYYY-MM-DD` can name, begins then.
 */
function windowEnding(day: string, length: number): Scope['window'] {
	const first = Math.max(
		Date.parse(`${day}T00:00:00Z`) - (length - 1) * 24 * 60 * 60_000,
		Date.parse('0001-01-01T00:00:00Z')
	);
	return { first: new Date(first).toISOString().slice(0, 10), last: day };
}

/** The condition on `answer`, `call` and `run` in a query for the answers in the scope. */
function inScope({ organisationId, window, providers, measurementStart }: Scope): SQL {
	return and(
		eq(run.organisationId, organisationId),
		between(run.day, window.first, window.last),
		measurementStart === null ? undefined : gte(run.day, measurementStart),
		providers.length > 0 ? inArray(call.provider, providers) : undefined
	)!;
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

/** What is counted of some answers. */
interface Counts {
	/** The number of answers. */
	basis: number;
	/** The number of the answers that hold a hit of the kind for the tracked company. */
	withHit(kind: HitKind, trackedCompanyId: string): number;
}

type HitKind = (typeof hitKind.enumValues)[number];

const noCounts: Counts = { basis: 0, withHit: () => 0 };

/**
 * Counts the answers in the scope whose analysis is current, broken down into
 * rows. The breakdown is a query over `counted`, the answers counted, with the
 * columns `answer_id`, `provider` and `question_id`, that gives the key of the
 * row, or rows, that each answer is in, as `answer_id` and `key`. A row that
 * holds no answer is left out.
 */
async function countBy(tx: Executor, scope: Scope, breakdown: SQL): Promise<Map<string, Counts>> {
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

	const counts = new Map<string, Counts>();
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

/** The value of the counts for the answers that `withHit` picks out of them. */
function valueOf(counts: Counts, withHit: (counts: Counts) => number): Value {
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

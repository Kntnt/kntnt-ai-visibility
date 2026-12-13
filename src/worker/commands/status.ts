import { and, asc, desc, eq, inArray, sql, type AnyColumn } from 'drizzle-orm';
import { dayIn, timeIn } from '#lib/server/clock.ts';
import { analysisFailure, answer, call, question, run } from '#lib/server/db/schema.ts';
import { awaitingAnalysis } from '#lib/server/hits.ts';
import { agreeing, count } from '#lib/server/words.ts';
import { findOrganisation, readOptions, type Command } from '../command.ts';

/** How many of the latest runs `status` shows. */
const latestRuns = 10;

/**
 * `status [--organisation <slug>]`: shows how the collection of the
 * installation's organisation is going:
 * its latest runs, when and how each started, its status, and how its calls
 * went; the calls that failed in them, and why; how many of its answers await
 * analysis, and while the analysis keeps failing, its latest error; and the
 * month's calls, tokens and searches per provider, which is what the providers
 * charge for.
 */
export const status: Command = async ({ db, clock, print }, args) => {
	const options = readOptions(args, 'status [--organisation <slug>]', {});
	const organisation = await findOrganisation(db, options.organisation);
	print(`Organisation: ${organisation.name} (${organisation.slug})`);

	const callsThat = (...statuses: (typeof call.status.enumValues)[number][]) =>
		sql<number>`count(${call.id}) filter (where ${inArray(call.status, statuses)})::int`;
	const runs = await db
		.select({
			id: run.id,
			startedAt: run.startedAt,
			trigger: run.trigger,
			status: run.status,
			succeeded: callsThat('done'),
			failed: callsThat('failed'),
			// A call being made counts as still waiting for its answer.
			waiting: callsThat('waiting', 'running')
		})
		.from(run)
		.leftJoin(call, eq(call.runId, run.id))
		.where(eq(run.organisationId, organisation.id))
		.groupBy(run.id)
		.orderBy(desc(run.startedAt))
		.limit(latestRuns);

	if (runs.length === 0) {
		print('No runs yet.');
		return;
	}
	print(`The latest runs, with times in ${organisation.timeZone}:`);
	for (const r of runs) {
		const how = r.trigger === 'hand' ? 'by hand' : 'by the schedule';
		print(
			`  ${timeIn(organisation.timeZone, r.startedAt)}, ${how}, ${r.status}: ` +
				`${r.succeeded} succeeded, ${r.failed} failed, ${r.waiting} still waiting.`
		);
	}

	const failed = await db
		.select({
			startedAt: run.startedAt,
			provider: call.provider,
			question: question.text,
			attempts: call.attempts,
			lastError: call.lastError
		})
		.from(call)
		.innerJoin(run, eq(run.id, call.runId))
		.innerJoin(question, eq(question.id, call.questionId))
		.where(
			and(
				inArray(
					call.runId,
					runs.map((r) => r.id)
				),
				eq(call.status, 'failed')
			)
		)
		.orderBy(desc(run.startedAt), asc(call.provider), asc(question.text));
	if (failed.length === 0) {
		print('No calls failed in these runs.');
	} else {
		print('The calls that failed in these runs:');
		for (const f of failed) {
			print(
				`  ${timeIn(organisation.timeZone, f.startedAt)}, ${f.provider}, "${f.question}", ` +
					`failed after ${count(f.attempts, 'attempt')}: ${f.lastError}`
			);
		}
	}

	const [{ awaiting }] = await db
		.select({ awaiting: sql<number>`count(*)`.mapWith(Number) })
		.from(answer)
		.innerJoin(call, eq(call.id, answer.callId))
		.innerJoin(run, eq(run.id, call.runId))
		.where(and(eq(run.organisationId, organisation.id), awaitingAnalysis()));
	if (awaiting === 0) {
		print('No answers await analysis.');
	} else {
		print(`${count(awaiting, 'answer')} ${agreeing(awaiting, 'await')} analysis.`);
		// The analysis keeps failing while answers await it and its latest attempt failed.
		const [failure] = await db
			.select()
			.from(analysisFailure)
			.where(eq(analysisFailure.organisationId, organisation.id));
		if (failure) {
			print(
				`The analysis keeps failing, most recently at ` +
					`${timeIn(organisation.timeZone, failure.failedAt)}: ${failure.error}`
			);
		}
	}

	// The month in the organisation's time zone, as the days of its runs are.
	const now = new Date(clock.now());
	const month = dayIn(organisation.timeZone, now).slice(0, 7);
	const monthName = new Intl.DateTimeFormat('en-GB', {
		timeZone: organisation.timeZone,
		month: 'long',
		year: 'numeric'
	}).format(now);
	const sum = (column: AnyColumn) => sql<number>`sum(${column})`.mapWith(Number);
	const use = await db
		.select({
			provider: call.provider,
			calls: sql<number>`count(*)`.mapWith(Number),
			inputTokens: sum(call.inputTokens),
			outputTokens: sum(call.outputTokens),
			searches: sum(call.searches)
		})
		.from(call)
		.innerJoin(run, eq(run.id, call.runId))
		.where(
			and(eq(run.organisationId, organisation.id), sql`to_char(${run.day}, 'YYYY-MM') = ${month}`)
		)
		.groupBy(call.provider)
		.orderBy(call.provider);
	if (use.length === 0) {
		print(`No calls in ${monthName}.`);
		return;
	}
	print(`Use in ${monthName}, per provider:`);
	for (const u of use) {
		print(
			`  ${u.provider}: ${count(u.calls, 'call')}, ${count(u.inputTokens, 'input token')}, ` +
				`${count(u.outputTokens, 'output token')}, ${count(u.searches, 'search', 'searches')}.`
		);
	}
};

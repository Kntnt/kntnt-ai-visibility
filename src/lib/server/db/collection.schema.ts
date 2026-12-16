// The collection: the runs, their calls, and the answers the calls gave.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	date,
	index,
	integer,
	jsonb,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import type { SourceReference } from '../../analysis/index.ts';
import { organisation } from './auth.schema.ts';
import { question } from './settings.schema.ts';

export const runTrigger = pgEnum('run_trigger', ['schedule', 'hand']);
export const runStatus = pgEnum('run_status', ['running', 'complete']);

/**
 * One occasion on which the questions are put to the providers, by the
 * schedule or by hand. An organisation has at most one scheduled run a day,
 * and any number by hand.
 */
export const run = pgTable(
	'run',
	{
		id: uuid().primaryKey().defaultRandom(),
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		/** The day the run belongs to, in the organisation's time zone. */
		day: date({ mode: 'string' }).notNull(),
		trigger: runTrigger().notNull(),
		startedAt: timestamp({ withTimezone: true }).notNull(),
		/** Complete once none of its calls is waiting or running. */
		status: runStatus().notNull()
	},
	(t) => [
		index().on(t.organisationId, t.startedAt),
		uniqueIndex('run_one_scheduled_a_day')
			.on(t.organisationId, t.day)
			.where(sql`${t.trigger} = 'schedule'`)
	]
);

export const callStatus = pgEnum('call_status', ['waiting', 'running', 'done', 'failed']);

/** One question put to one provider at a run. It gives an answer or fails. */
export const call = pgTable(
	'call',
	{
		id: uuid().primaryKey().defaultRandom(),
		runId: uuid()
			.notNull()
			.references(() => run.id),
		questionId: uuid()
			.notNull()
			.references(() => question.id),
		/**
		 * The question's text when the call was made, which the call asks, and
		 * which keeps its wording when a correction changes the question's text.
		 */
		questionText: text().notNull(),
		/** The provider's name in the settings, such as `claude`. */
		provider: text().notNull(),
		status: callStatus().notNull(),
		attempts: integer().notNull(),
		/** The error of the latest attempt that failed. */
		lastError: text(),
		/** When the latest attempt started. */
		startedAt: timestamp({ withTimezone: true }),
		/** When the call was done or failed. */
		endedAt: timestamp({ withTimezone: true }),
		// What its attempts used, summed, also those that failed.
		inputTokens: integer().notNull(),
		outputTokens: integer().notNull(),
		searches: integer().notNull()
	},
	(t) => [index().on(t.runId)]
);

/**
 * Why an answer ended, the same for every provider: it was complete, it was cut
 * off at the longest answer allowed, the provider refused, or something else.
 */
export type FinishReason = 'stop' | 'length' | 'content-filter' | 'other';

/**
 * The text and source references a provider gave in a successful call, with
 * all that is needed to work anything out again from it later. The database
 * refuses to change or remove an answer once it is stored.
 */
export const answer = pgTable('answer', {
	id: uuid().primaryKey().defaultRandom(),
	callId: uuid()
		.notNull()
		.unique()
		.references(() => call.id),
	modelAskedFor: text().notNull(),
	modelThatAnswered: text().notNull(),
	// The settings it was asked with.
	effort: text().notNull(),
	webSearch: boolean().notNull(),
	country: text(),
	longestAnswer: integer().notNull(),
	askedAt: timestamp({ withTimezone: true }).notNull(),
	answeredAt: timestamp({ withTimezone: true }).notNull(),
	text: text().notNull(),
	/** In the order the provider gave them. */
	sourceReferences: jsonb().$type<SourceReference[]>().notNull(),
	finishReason: text().$type<FinishReason>().notNull(),
	/** The provider's own reason, word for word, if it gave one. */
	rawFinishReason: text(),
	inputTokens: integer().notNull(),
	outputTokens: integer().notNull(),
	searches: integer().notNull(),
	/** Every response the provider gave for the answer, in order. */
	rawResponses: jsonb().$type<unknown[]>().notNull()
});

/**
 * The worker's heartbeat: the time the planner last began to plan, which it
 * notes each minute before it plans anything, so that `/health` and the
 * worker's health check can tell a worker that has stopped or hung. The
 * installation has one, so the table holds one row at most, missing until the
 * planner first plans.
 */
export const workerHeartbeat = pgTable(
	'worker_heartbeat',
	{
		/** Always true, so that there is never a second row. */
		id: boolean().primaryKey().default(true),
		notedAt: timestamp({ withTimezone: true }).notNull()
	},
	(t) => [check('worker_heartbeat_one_row', sql`${t.id}`)]
);

/**
 * The latest release of the tool, as the worker last learnt it from GitHub,
 * and when it last asked, so that it asks at most once in 24 hours, also
 * across its restarts. Status and `status` tell administrators of it where
 * it is newer than the release that runs. The installation has one, so the
 * table holds one row at most, missing until the worker first asks.
 */
export const latestRelease = pgTable(
	'latest_release',
	{
		/** Always true, so that there is never a second row. */
		id: boolean().primaryKey().default(true),
		/** When the worker last asked GitHub, whatever came of it. */
		askedAt: timestamp({ withTimezone: true }).notNull(),
		/**
		 * The latest release's tag, as the last answer that could be read gave
		 * it, such as `v0.9.0`, whatever its form; none until an answer could be read.
		 */
		tag: text()
	},
	(t) => [check('latest_release_one_row', sql`${t.id}`)]
);

// The collection: the runs, their calls, and the answers the calls gave.
import { sql } from 'drizzle-orm';
import {
	boolean,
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

/** A link that a provider gives with an answer as one of its sources. */
export interface SourceReference {
	/** The title the provider gave, if it gave one. */
	title: string | null;
	url: string;
	/**
	 * Set for a link that is the provider's own redirect, which may stop working:
	 * whether it could be followed when the call was made, and if so, the
	 * address it led to.
	 */
	redirect?: { followed: true; finalUrl: string } | { followed: false };
}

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
	location: text(),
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

// The analysis: the hits found in each answer, a record per answer of the
// rules they were found by, and the latest error of an analysis that fails.
// All of it is worked out from the answers, and can be worked out again.
import { sql } from 'drizzle-orm';
import {
	check,
	index,
	integer,
	pgEnum,
	pgTable,
	text,
	timestamp,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { organisation } from './auth.schema.ts';
import { answer } from './collection.schema.ts';
import { domain, trackedBrand } from './settings.schema.ts';

export const hitKind = pgEnum('hit_kind', ['mention', 'citation']);

/**
 * A mention or a citation found in an answer: one per tracked brand and name
 * variant, or per domain and address. A hit goes when its tracked brand or
 * domain goes.
 */
export const hit = pgTable(
	'hit',
	{
		id: uuid().primaryKey().defaultRandom(),
		answerId: uuid()
			.notNull()
			.references(() => answer.id),
		kind: hitKind().notNull(),
		/** For a citation, the tracked brand whose domain the address points to. */
		trackedBrandId: uuid()
			.notNull()
			.references(() => trackedBrand.id, { onDelete: 'cascade' }),
		/** For a mention, the name variant found. */
		nameVariant: text(),
		/** For a citation, the domain whose pattern the address matched. */
		domainId: uuid().references(() => domain.id, { onDelete: 'cascade' }),
		/** For a citation, the address that points to the domain. */
		address: text()
	},
	(t) => [
		uniqueIndex('hit_one_mention')
			.on(t.answerId, t.trackedBrandId, t.nameVariant)
			.where(sql`${t.kind} = 'mention'`),
		// By a hash of the address, since an index cannot hold an address of any length.
		uniqueIndex('hit_one_citation')
			.on(t.answerId, t.domainId, sql`md5(${t.address})`)
			.where(sql`${t.kind} = 'citation'`),
		index().on(t.answerId),
		index().on(t.trackedBrandId),
		index().on(t.domainId),
		check(
			'hit_mention_or_citation',
			sql`case ${t.kind} when 'mention' then ${t.nameVariant} is not null and ${t.domainId} is null and ${t.address} is null else ${t.nameVariant} is null and ${t.domainId} is not null and ${t.address} is not null end`
		)
	]
);

/**
 * The version of the rules that an answer's hits were worked out with. An
 * answer with no record, or with a record of another version than the
 * current, awaits analysis.
 */
export const analysisRecord = pgTable('analysis_record', {
	answerId: uuid()
		.primaryKey()
		.references(() => answer.id),
	rulesVersion: integer().notNull()
});

/**
 * The latest error of an organisation's analysis, and since when the analysis
 * has been failing, kept from when an analysis fails until a batch of the
 * organisation's answers succeeds, so that `status` can show it and `/health`
 * can tell an analysis that keeps failing.
 */
export const analysisFailure = pgTable('analysis_failure', {
	organisationId: text()
		.primaryKey()
		.references(() => organisation.id),
	/** When the latest failure was. */
	failedAt: timestamp({ withTimezone: true }).notNull(),
	error: text().notNull(),
	/** When the first failure was, since a batch last succeeded. */
	failingSince: timestamp({ withTimezone: true }).notNull()
});

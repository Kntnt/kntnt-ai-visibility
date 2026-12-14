// The settings of each organisation, which the import writes, and the change records
// that it and the worker keep of changes that can affect the metrics.
import { sql } from 'drizzle-orm';
import {
	boolean,
	check,
	foreignKey,
	index,
	integer,
	pgEnum,
	pgTable,
	primaryKey,
	text,
	time,
	timestamp,
	unique,
	uniqueIndex,
	uuid
} from 'drizzle-orm/pg-core';
import { organisation } from './auth.schema.ts';

/** How many times a week every question is put to every provider, and when the runs start. */
export const schedule = pgTable(
	'schedule',
	{
		organisationId: text()
			.primaryKey()
			.references(() => organisation.id),
		timesAWeek: integer().notNull(),
		/** In the organisation's time zone. */
		timeOfDay: time().notNull()
	},
	(t) => [check('schedule_times_a_week', sql`${t.timesAWeek} between 1 and 7`)]
);

/**
 * How an organisation asks one provider. A provider switched off keeps its
 * settings. Each provider's own rules for them are its adapter's to check.
 */
export const providerSetting = pgTable(
	'provider_setting',
	{
		id: uuid().primaryKey().defaultRandom(),
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		/** The provider's name in the settings file, such as `claude`. */
		provider: text().notNull(),
		switchedOn: boolean().notNull(),
		model: text().notNull(),
		effort: text().notNull(),
		webSearch: boolean().notNull(),
		/** The country a provider's web search acts from, where it takes one. */
		country: text(),
		/** The longest answer allowed, in tokens. */
		longestAnswer: integer().notNull(),
		/**
		 * The model the provider last reported answering with. The worker keeps it,
		 * so that it notices when the provider changes the model.
		 */
		reportedModel: text(),
		/** Its place in the order of the settings, among the organisation's providers, counting from 0, as the import writes it. */
		position: integer().notNull()
	},
	(t) => [unique().on(t.organisationId, t.provider)]
);

export const grouping = pgTable(
	'grouping',
	{
		id: uuid().primaryKey().defaultRandom(),
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		name: text().notNull(),
		/** Its place in the order of the settings, among the organisation's groupings, counting from 0, as the import writes it. */
		position: integer().notNull()
	},
	(t) => [unique().on(t.organisationId, t.name)]
);

export const group = pgTable(
	'group',
	{
		id: uuid().primaryKey().defaultRandom(),
		groupingId: uuid()
			.notNull()
			.references(() => grouping.id, { onDelete: 'cascade' }),
		name: text().notNull(),
		/** Its place in the order of the settings, among its grouping's groups, counting from 0, as the import writes it. */
		position: integer().notNull()
	},
	(t) => [unique().on(t.groupingId, t.name), unique().on(t.id, t.groupingId)]
);

/** A day of the week, numbered as ISO 8601 and PostgreSQL's `isodow` do: 1 is Monday and 7 is Sunday. */
export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const questionStatus = pgEnum('question_status', ['active', 'paused', 'archived']);

/**
 * A question is known by its text, so rewording it makes a new one. An archived
 * question is no longer asked, but is kept, with its answers, and is the same
 * question if it comes back.
 */
export const question = pgTable(
	'question',
	{
		id: uuid().primaryKey().defaultRandom(),
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		text: text().notNull(),
		status: questionStatus().notNull(),
		/**
		 * The days of the week the schedule asks it on, as many as the times a
		 * week. A paused question keeps its days; an archived one has none, and
		 * gets new ones if it comes back.
		 */
		days: integer().array().$type<Weekday[]>(),
		/** Its place in the order of the settings, among the organisation's questions, the archived ones last, counting from 0, as the import writes it. */
		position: integer().notNull()
	},
	(t) => [unique().on(t.organisationId, t.text)]
);

/** The group a question is in, in one grouping. A question is in at most one group of each. */
export const questionGroup = pgTable(
	'question_group',
	{
		questionId: uuid()
			.notNull()
			.references(() => question.id),
		groupingId: uuid().notNull(),
		groupId: uuid().notNull()
	},
	(t) => [
		primaryKey({ columns: [t.questionId, t.groupingId] }),
		foreignKey({
			columns: [t.groupId, t.groupingId],
			foreignColumns: [group.id, group.groupingId]
		}).onDelete('cascade')
	]
);

/** A brand whose mentions and citations are counted: the own brand, or a competitor. */
export const trackedBrand = pgTable(
	'tracked_brand',
	{
		id: uuid().primaryKey().defaultRandom(),
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		name: text().notNull(),
		own: boolean().notNull(),
		/** The forms of the name that count as a mention. */
		nameVariants: text().array().notNull(),
		/** Its place in the order of the settings, among the organisation's tracked brands, counting from 0, as the import writes it. */
		position: integer().notNull()
	},
	(t) => [
		unique().on(t.organisationId, t.name),
		uniqueIndex('tracked_brand_one_own')
			.on(t.organisationId)
			.where(sql`${t.own}`)
	]
);

/**
 * A domain of a tracked brand's, with the pattern that decides which links to
 * it are citations. Two brands may each have the same domain.
 */
export const domain = pgTable(
	'domain',
	{
		id: uuid().primaryKey().defaultRandom(),
		trackedBrandId: uuid()
			.notNull()
			.references(() => trackedBrand.id, { onDelete: 'cascade' }),
		name: text().notNull(),
		/** A regular expression. */
		pattern: text().notNull()
	},
	(t) => [unique().on(t.trackedBrandId, t.name)]
);

/** A dated record of a change to the settings that can affect the metrics. */
export const changeRecord = pgTable(
	'change_record',
	{
		id: uuid().primaryKey().defaultRandom(),
		organisationId: text()
			.notNull()
			.references(() => organisation.id),
		recordedAt: timestamp({ withTimezone: true }).notNull(),
		/** What the change is to, such as `question` or `provider`. */
		kind: text().$type<ChangeKind>().notNull(),
		description: text().notNull()
	},
	(t) => [index().on(t.organisationId, t.recordedAt)]
);

/** What a change record is about. `model` is a change of the model a provider reports, which the worker notices. */
export type ChangeKind =
	| 'schedule'
	| 'endings'
	| 'measurement-start'
	| 'provider'
	| 'model'
	| 'grouping'
	| 'tracked-brand'
	| 'domain'
	| 'question';

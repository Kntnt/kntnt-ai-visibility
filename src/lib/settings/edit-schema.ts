import { z } from 'zod';
import type { QuestionStatus } from '#lib/server/db/schema.ts';

// The edits that change an organisation's settings, declared once, as the
// schema that reads them where they come from the browser, from which their
// type is inferred. Each edit names its item by its id, a provider by its
// name, and gives only the fields it changes. A new item has an id that
// whoever makes the edit gives it, a UUID, so that later edits can name it.
// A new item goes last in its list; only `order` changes the order.

const id = z.string();
const set = <T extends z.ZodRawShape>(shape: T) => z.strictObject(shape).partial();

/** A question's status, as an edit sets it: an archived question is archived, or brought back, by edits of their own. */
const status = z.enum(['active', 'paused'] satisfies QuestionStatus[]);

/** What an edit sets a question's status to. */
export type ActiveOrPaused = z.infer<typeof status>;

const scheduleValues = z.strictObject({
	timesAWeek: z.number(),
	/** As `HH:MM`, in the organisation's time zone. */
	timeOfDay: z.string()
});

/** The schedule's values. */
export type ScheduleValues = z.infer<typeof scheduleValues>;

const providerValues = z.strictObject({
	switchedOn: z.boolean(),
	model: z.string(),
	effort: z.string(),
	webSearch: z.boolean(),
	/** The country the web search acts from, as a two-letter code, or null for none. */
	country: z.string().nullable(),
	/** In tokens. */
	longestAnswer: z.number()
});

/** How the organisation asks a provider, apart from which provider it is. */
export type ProviderValues = z.infer<typeof providerValues>;

/** One edit of the settings, of any kind. */
export const edit = z.discriminatedUnion('edit', [
	z.strictObject({
		edit: z.literal('organisation'),
		set: set({
			name: z.string(),
			timeZone: z.string(),
			/** As `YYYY-MM-DD`, or null for none. */
			measurementStart: z.string().nullable()
		})
	}),
	/**
	 * An ending, added or removed alone, so that a save keeps those that
	 * another session added or removed meanwhile. One there already is not
	 * added again, and one gone already is not removed.
	 */
	z.strictObject({ edit: z.literal('add-ending'), ending: z.string() }),
	z.strictObject({ edit: z.literal('remove-ending'), ending: z.string() }),
	/** Both fields are needed while there is no schedule. */
	z.strictObject({ edit: z.literal('schedule'), set: scheduleValues.partial() }),
	z.strictObject({ edit: z.literal('add-provider'), provider: z.string(), values: providerValues }),
	z.strictObject({
		edit: z.literal('provider'),
		provider: z.string(),
		set: providerValues.partial()
	}),
	/**
	 * A provider's API key, entered in Settings, which is stored sealed with
	 * the key secret, and never in the settings.
	 */
	z.strictObject({ edit: z.literal('api-key'), provider: z.string(), key: z.string() }),
	z.strictObject({ edit: z.literal('add-grouping'), id, name: z.string() }),
	z.strictObject({ edit: z.literal('grouping'), id, set: z.strictObject({ name: z.string() }) }),
	z.strictObject({ edit: z.literal('remove-grouping'), id }),
	z.strictObject({ edit: z.literal('add-group'), id, grouping: id, name: z.string() }),
	z.strictObject({ edit: z.literal('group'), id, set: z.strictObject({ name: z.string() }) }),
	/** Takes the questions in it out of it. */
	z.strictObject({ edit: z.literal('remove-group'), id }),
	/** The first tracked brand added becomes the own brand. */
	z.strictObject({
		edit: z.literal('add-tracked-brand'),
		id,
		name: z.string(),
		nameVariants: z.array(z.string())
	}),
	z.strictObject({
		edit: z.literal('tracked-brand'),
		id,
		set: z.strictObject({ name: z.string() })
	}),
	/**
	 * A tracked brand's name variant, added or removed alone, as an ending is,
	 * so that a save keeps those that another session added or removed meanwhile.
	 */
	z.strictObject({
		edit: z.literal('add-name-variant'),
		trackedBrand: id,
		nameVariant: z.string()
	}),
	z.strictObject({
		edit: z.literal('remove-name-variant'),
		trackedBrand: id,
		nameVariant: z.string()
	}),
	/** Makes a competitor the own brand, and the own brand a competitor. */
	z.strictObject({ edit: z.literal('make-own-brand'), id }),
	/** Of a competitor: the own brand can't be removed. */
	z.strictObject({ edit: z.literal('remove-tracked-brand'), id }),
	z.strictObject({
		edit: z.literal('add-domain'),
		id,
		trackedBrand: id,
		name: z.string(),
		pattern: z.string()
	}),
	z.strictObject({ edit: z.literal('domain'), id, set: z.strictObject({ pattern: z.string() }) }),
	z.strictObject({ edit: z.literal('remove-domain'), id }),
	/** With the ids of the groups it is in. */
	z.strictObject({
		edit: z.literal('add-question'),
		id,
		text: z.string(),
		status,
		groups: z.array(id)
	}),
	/** The groups by the id of each grouping, with a group's id, or null to take it out of the grouping. */
	z.strictObject({
		edit: z.literal('question'),
		id,
		set: set({ status, groups: z.record(z.string(), id.nullable()) })
	}),
	/**
	 * A new text for the same question, which keeps its answers and days. A
	 * text outside the correction rule needs `moreThanACorrection`, which says
	 * that the administrator knows it is more than a correction.
	 */
	z.strictObject({
		edit: z.literal('correct-question'),
		id,
		text: z.string(),
		moreThanACorrection: z.boolean().optional()
	}),
	/**
	 * A new question for a new text, with the id given it, which takes the
	 * question's place in the order, its groups and its status, and gets new
	 * days, while the question is archived with its answers. It comes after the
	 * question's other edits.
	 */
	z.strictObject({ edit: z.literal('reword-question'), id, newId: id, text: z.string() }),
	z.strictObject({ edit: z.literal('archive-question'), id }),
	/** Makes an archived question active again, with new days. */
	z.strictObject({ edit: z.literal('bring-back-question'), id }),
	/**
	 * The order of the settings, as the settings file gives it: the items named
	 * first, in this order, and those not named after them, in their order.
	 */
	z.strictObject({
		edit: z.literal('order'),
		providers: z.array(z.string()).optional(),
		groupings: z.array(id).optional(),
		/** The groups of each grouping, by the grouping's id. */
		groups: z.record(z.string(), z.array(id)).optional(),
		trackedBrands: z.array(id).optional(),
		/** The domains of each tracked brand, by the tracked brand's id. */
		domains: z.record(z.string(), z.array(id)).optional(),
		questions: z.array(id).optional()
	})
]);

/** A change to the settings. */
export type Edit = z.infer<typeof edit>;

import { z } from 'zod';
import type { Edit } from '../../worker/settings/edits.ts';

// The edits of the settings that Settings sends with a review or a save, as
// JSON in a field of its form, read with care, since they come from the
// browser: every kind of edit the settings module takes, each with only the
// fields it may have.

const id = z.string();
const set = <T extends z.ZodRawShape>(shape: T) => z.strictObject(shape).partial();

const organisation = z.strictObject({
	edit: z.literal('organisation'),
	set: set({
		name: z.string(),
		timeZone: z.string(),
		endings: z.array(z.string()),
		measurementStart: z.string().nullable()
	})
});

const schedule = z.strictObject({
	edit: z.literal('schedule'),
	set: set({ timesAWeek: z.number(), timeOfDay: z.string() })
});

const providerValues = {
	switchedOn: z.boolean(),
	model: z.string(),
	effort: z.string(),
	webSearch: z.boolean(),
	country: z.string().nullable(),
	longestAnswer: z.number()
};

const edit = z.discriminatedUnion('edit', [
	organisation,
	schedule,
	z.strictObject({
		edit: z.literal('add-provider'),
		provider: z.string(),
		values: z.strictObject(providerValues)
	}),
	z.strictObject({ edit: z.literal('provider'), provider: z.string(), set: set(providerValues) }),
	z.strictObject({ edit: z.literal('api-key'), provider: z.string(), key: z.string() }),
	z.strictObject({ edit: z.literal('add-grouping'), id, name: z.string() }),
	z.strictObject({ edit: z.literal('grouping'), id, set: z.strictObject({ name: z.string() }) }),
	z.strictObject({ edit: z.literal('remove-grouping'), id }),
	z.strictObject({ edit: z.literal('add-group'), id, grouping: id, name: z.string() }),
	z.strictObject({ edit: z.literal('group'), id, set: z.strictObject({ name: z.string() }) }),
	z.strictObject({ edit: z.literal('remove-group'), id }),
	z.strictObject({
		edit: z.literal('add-tracked-brand'),
		id,
		name: z.string(),
		nameVariants: z.array(z.string())
	}),
	z.strictObject({
		edit: z.literal('tracked-brand'),
		id,
		set: set({ name: z.string(), nameVariants: z.array(z.string()) })
	}),
	z.strictObject({ edit: z.literal('make-own-brand'), id }),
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
	z.strictObject({
		edit: z.literal('add-question'),
		id,
		text: z.string(),
		status: z.enum(['active', 'paused']),
		groups: z.array(id)
	}),
	z.strictObject({
		edit: z.literal('question'),
		id,
		set: set({
			status: z.enum(['active', 'paused']),
			groups: z.record(z.string(), id.nullable())
		})
	}),
	z.strictObject({
		edit: z.literal('correct-question'),
		id,
		text: z.string(),
		moreThanACorrection: z.boolean().optional()
	}),
	z.strictObject({ edit: z.literal('reword-question'), id, newId: id, text: z.string() }),
	z.strictObject({ edit: z.literal('archive-question'), id }),
	z.strictObject({ edit: z.literal('bring-back-question'), id }),
	z.strictObject({
		edit: z.literal('order'),
		providers: z.array(z.string()).optional(),
		groupings: z.array(id).optional(),
		groups: z.record(z.string(), z.array(id)).optional(),
		trackedBrands: z.array(id).optional(),
		questions: z.array(id).optional()
	})
]);

/** The edits sent as JSON, or undefined where the text is not a list of edits. */
export function readEdits(text: string): Edit[] | undefined {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return undefined;
	}
	const parsed = z.array(edit).safeParse(json);
	if (!parsed.success) return undefined;
	const edits: Edit[] = parsed.data;
	return edits;
}

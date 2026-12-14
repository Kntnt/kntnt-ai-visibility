import { z } from 'zod';
import { edit, type Edit } from '#lib/settings/edit-schema.ts';

// The edits of the settings that Settings sends with a review or a save, as
// JSON in a field of its form, read with care, since they come from the
// browser: every kind of edit the settings module takes, each with only the
// fields it may have.

/** The edits sent as JSON, or undefined where the text is not a list of edits. */
export function readEdits(text: string): Edit[] | undefined {
	let json: unknown;
	try {
		json = JSON.parse(text);
	} catch {
		return undefined;
	}
	const parsed = z.array(edit).safeParse(json);
	return parsed.success ? parsed.data : undefined;
}

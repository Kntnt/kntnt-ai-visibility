import type { Draft, DraftField } from './draft.svelte.ts';
import type { Edit, HeldSettings } from '../../worker/settings/edits.ts';

// The changes to the questions that Settings' Questions section puts in the
// draft, each under a key of the question's own, `question:<id>.<change>`, so
// that the changes to one question can be taken out of the draft together.
// A question added in the draft, and one archived or brought back there, is
// one change; archiving or bringing back a question undoes a change of the
// other kind, rather than adding one. The group a question is in of a
// grouping is a change of its own, `question:<id>.groups.<grouping id>`, for
// a question added in the draft too, so that the groups it is put in may be
// added in the draft after it.

/** What a question's status can be set to: an archived question is archived, or brought back. */
export type QuestionStatus = 'active' | 'paused';

/** The prefix of the keys of the question's changes in the draft. */
const of = (id: string) => `question:${id}.`;
const keys = {
	add: (id: string) => `${of(id)}add`,
	status: (id: string) => `${of(id)}status`,
	archive: (id: string) => `${of(id)}archive`,
	bringBack: (id: string) => `${of(id)}bring-back`,
	group: (id: string, grouping: string) => `${of(id)}groups.${grouping}`
};

/** Puts a new question, active and in no group, last in the draft, and gives its id. */
export function addQuestion(draft: Draft, text: string): string {
	const id = crypto.randomUUID();
	draft.set(keys.add(id), { edit: 'add-question', id, text, status: 'active', groups: [] });
	return id;
}

/** Whether the draft adds the question. */
export function isAdded(draft: Draft, id: string): boolean {
	return draft.has(keys.add(id));
}

/** Whether the draft brings the question back. */
export function isBroughtBack(draft: Draft, id: string): boolean {
	return draft.has(keys.bringBack(id));
}

/** Whether the draft archives the question. */
export function isArchived(draft: Draft, id: string): boolean {
	return draft.has(keys.archive(id));
}

/**
 * Archives the question in the draft, which takes its other changes out of
 * it. A question that the draft adds, or brings back, leaves the draft
 * instead, as it was held.
 */
export function archiveQuestion(draft: Draft, id: string): void {
	const undone = isAdded(draft, id) || isBroughtBack(draft, id);
	draft.unsetAll(of(id));
	if (!undone) draft.set(keys.archive(id), { edit: 'archive-question', id });
}

/** Brings the archived question back in the draft, or, where the draft archives it, takes that out. */
export function bringBackQuestion(draft: Draft, id: string): void {
	if (isArchived(draft, id)) draft.unset(keys.archive(id));
	else draft.set(keys.bringBack(id), { edit: 'bring-back-question', id });
}

/**
 * The question's status, as a field of the draft. A question that the draft
 * adds has its status in the edit that adds it, and one brought back is
 * active, unless it is paused too.
 */
export function statusField(draft: Draft, id: string): DraftField<QuestionStatus> {
	const field = draft.field<QuestionStatus>(keys.status(id), {
		held: () => {
			const held = draft.held.questions.find((q) => q.id === id);
			return held?.status === 'paused' ? 'paused' : 'active';
		},
		edit: (status) => ({ edit: 'question', id, set: { status } }),
		at: { item: 'question', id },
		name: 'status'
	});
	const added = () => draft.value<Extract<Edit, { edit: 'add-question' }>>(keys.add(id));
	return {
		get value() {
			return added()?.status ?? field.value;
		},
		set value(status: QuestionStatus) {
			const edit = added();
			if (edit) draft.set(keys.add(id), { ...edit, status });
			else field.value = status;
		},
		get changed() {
			return field.changed;
		},
		get errors() {
			return field.errors;
		}
	};
}

/**
 * The group the question is in of the grouping, by its id, or null for none,
 * as a field of the draft. A question that the draft adds is in none until
 * it is put in one, and its field is not marked changed, as the question is
 * marked added.
 */
export function groupField(draft: Draft, id: string, grouping: string): DraftField<string | null> {
	const field = draft.field<string | null>(keys.group(id, grouping), {
		held: () => heldGroup(draft, id, grouping),
		edit: (group) => ({ edit: 'question', id, set: { groups: { [grouping]: group } } }),
		at: { item: 'question', id },
		name: 'groups'
	});
	return {
		get value() {
			return field.value;
		},
		set value(group: string | null) {
			field.value = group;
		},
		get changed() {
			return field.changed && !isAdded(draft, id);
		},
		get errors() {
			return field.errors;
		}
	};
}

/** The group the question is held in of the grouping, or null. */
function heldGroup(draft: Draft, id: string, grouping: string): string | null {
	return draft.held.questions.find((q) => q.id === id)?.groups[grouping] ?? null;
}

/**
 * Takes the questions out of the group in the draft, as removing the group
 * does: those that the draft puts in it, and those held in it that the draft
 * takes out, which removing it takes out all the same.
 */
export function leaveGroup(draft: Draft, grouping: string, group: string): void {
	for (const { id } of draft.after.questions) {
		const key = keys.group(id, grouping);
		if (!draft.has(key)) continue;
		const field = groupField(draft, id, grouping);
		if (field.value === group) field.value = null;
		if (field.value === null && heldGroup(draft, id, grouping) === group) draft.unset(key);
	}
}

/** Takes the questions' changes of their groups in the grouping out of the draft, as removing the grouping does. */
export function leaveGrouping(draft: Draft, grouping: string): void {
	for (const { id } of draft.after.questions) draft.unset(keys.group(id, grouping));
}

/** The question whose text is the one given, among those the settings in the draft hold, if any. */
export function questionWithText(settings: HeldSettings, text: string) {
	return settings.questions.find((q) => q.text === text.trim());
}

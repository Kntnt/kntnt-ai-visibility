import { correctionVerdict, type CorrectionVerdict } from '#lib/correction-rule.ts';
import type { Draft, DraftField } from './draft.svelte.ts';
import type { Edit, HeldSettings } from '../../worker/settings/edits.ts';

// The changes to the questions that Settings' Questions section puts in the
// draft, each under a key of the question's own, `question:<id>.<change>`, so
// that the changes to one question can be taken out of the draft together.
// A question added in the draft, and one archived or brought back there, is
// one change; archiving or bringing back a question undoes a change of the
// other kind, rather than adding one. A changed text is one change too,
// saved as a correction of the same question or as a new question, which
// archives the question; bringing that question back takes the change out.
// The group a question is in of a grouping is a change of its own,
// `question:<id>.groups.<grouping id>`, for a question added in the draft
// too, so that the groups it is put in may be added in the draft after it.

/** What a question's status can be set to: an archived question is archived, or brought back. */
export type QuestionStatus = 'active' | 'paused';

/** The prefix of the keys of the question's changes in the draft. */
const of = (id: string) => `question:${id}.`;
const keys = {
	add: (id: string) => `${of(id)}add`,
	status: (id: string) => `${of(id)}status`,
	archive: (id: string) => `${of(id)}archive`,
	bringBack: (id: string) => `${of(id)}bring-back`,
	group: (id: string, grouping: string) => `${of(id)}groups.${grouping}`,
	text: (id: string) => `${of(id)}text`
};

type AddQuestion = Extract<Edit, { edit: 'add-question' }>;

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

/** Whether the draft makes a new question of the question's changed text, which archives it. */
export function isReworded(draft: Draft, id: string): boolean {
	return draft.value<TextChange>(keys.text(id))?.as === 'new-question';
}

/**
 * The id that the question's changes in the draft are under: its own, or,
 * for a new question that the draft makes of a question's changed text, the
 * id of the question it replaces.
 */
export function draftIdOf(draft: Draft, id: string): string {
	for (const edit of draft.edits) {
		if (edit.edit === 'reword-question' && edit.newId === id) return edit.id;
	}
	return id;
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

/**
 * Brings the archived question back in the draft, or, where the draft
 * archives it, or makes a new question of its changed text, takes that out.
 */
export function bringBackQuestion(draft: Draft, id: string): void {
	if (isArchived(draft, id)) draft.unset(keys.archive(id));
	else if (isReworded(draft, id)) draft.unset(keys.text(id));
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
	const added = () => draft.value<AddQuestion>(keys.add(id));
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

/** What a changed text of a question is saved as: a correction of the same question, or a new question. */
export type SavedAs = 'correction' | 'new-question';

/** A change of a question's text, as the draft holds it. */
interface TextChange {
	text: string;
	as: SavedAs;
	/** Whether the administrator chose `as`; until then, the correction rule preselects it. */
	chosen: boolean;
	/** Whether "I know this is more than a correction" is ticked. */
	moreThanACorrection: boolean;
	/** The id of the new question, made once, so that it stays the same while the text changes. */
	newId: string;
}

/** A question's text, as a field of the draft, with what a changed text is saved as. */
export interface QuestionText extends DraftField<string> {
	/** How much the text changed, by the correction rule, or null while it is the text held. */
	readonly verdict: CorrectionVerdict | null;
	/** What the changed text is saved as. Set, it is the administrator's choice, which the rule no longer changes. */
	as: SavedAs;
	/** Whether "I know this is more than a correction" is ticked, which a correction outside the rule needs. */
	moreThanACorrection: boolean;
	/** The rule that the correction breaks while that is not ticked, in words, as the latest check found it. */
	readonly unticked: string[];
}

/**
 * The question's text, as a field of the draft. A changed text is saved as a
 * correction where only capitals and punctuation changed, and otherwise as a
 * new question, until the administrator chooses. A question that the draft
 * adds has its text in the edit that adds it, with nothing to choose.
 */
export function questionText(draft: Draft, id: string): QuestionText {
	const key = keys.text(id);
	const held = () => draft.held.questions.find((q) => q.id === id)?.text ?? '';
	const added = () => draft.value<AddQuestion>(keys.add(id));
	const change = () => draft.value<TextChange>(key);
	const put = (change: TextChange) => {
		const { text, as, newId, moreThanACorrection } = change;
		const edit: Edit =
			as === 'correction'
				? {
						edit: 'correct-question',
						id,
						text,
						...(moreThanACorrection && { moreThanACorrection })
					}
				: { edit: 'reword-question', id, newId, text };
		draft.set(key, edit, change);
	};
	return {
		get value() {
			return added()?.text ?? change()?.text ?? held();
		},
		set value(text: string) {
			const edit = added();
			if (edit) {
				draft.set(keys.add(id), { ...edit, text });
				return;
			}
			if (text === held()) {
				draft.unset(key);
				return;
			}
			const was = change();
			put({
				text,
				as: was?.chosen
					? was.as
					: correctionVerdict(held(), text) === 'case-and-punctuation'
						? 'correction'
						: 'new-question',
				chosen: was?.chosen ?? false,
				moreThanACorrection: was?.moreThanACorrection ?? false,
				newId: was?.newId ?? crypto.randomUUID()
			});
		},
		get changed() {
			return draft.has(key);
		},
		get errors() {
			const now = change();
			const at = now?.as === 'new-question' ? now.newId : id;
			return draft.errorsAt({ item: 'question', id: at }, 'text');
		},
		get verdict() {
			const now = change();
			return now ? correctionVerdict(held(), now.text) : null;
		},
		get as() {
			return change()?.as ?? 'correction';
		},
		set as(as: SavedAs) {
			const now = change();
			if (now) put({ ...now, as, chosen: true });
		},
		get moreThanACorrection() {
			return change()?.moreThanACorrection ?? false;
		},
		set moreThanACorrection(ticked: boolean) {
			const now = change();
			if (now) put({ ...now, moreThanACorrection: ticked });
		},
		get unticked() {
			return draft.errorsAt({ item: 'question', id }, 'moreThanACorrection');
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

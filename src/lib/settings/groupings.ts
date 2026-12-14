import type { Draft, DraftField } from './draft.svelte.ts';
import { leaveGroup, leaveGrouping } from './questions.ts';
import type { Edit } from '../../worker/settings/edits.ts';

// The changes to the groupings and their groups that Settings' Groupings
// section puts in the draft, each under a key of the grouping's own,
// `grouping:<id>.<change>`, and a group's under its grouping's,
// `grouping:<id>.group:<id>.<change>`, so that removing a grouping takes the
// changes to its groups out of the draft with it. A grouping or group added
// in the draft is one change, which removing it takes out again.

/** The prefix of the keys of the grouping's changes in the draft, and of a group's of it. */
const of = (id: string) => `grouping:${id}.`;
const ofGroup = (grouping: string, id: string) => `${of(grouping)}group:${id}.`;
const keys = {
	add: (id: string) => `${of(id)}add`,
	name: (id: string) => `${of(id)}name`,
	remove: (id: string) => `${of(id)}remove`,
	addGroup: (grouping: string, id: string) => `${ofGroup(grouping, id)}add`,
	groupName: (grouping: string, id: string) => `${ofGroup(grouping, id)}name`,
	removeGroup: (grouping: string, id: string) => `${ofGroup(grouping, id)}remove`
};

/** Puts a new grouping, with no groups, last in the draft, and gives its id. */
export function addGrouping(draft: Draft, name: string): string {
	const id = crypto.randomUUID();
	draft.set(keys.add(id), { edit: 'add-grouping', id, name });
	return id;
}

/** Whether the draft adds the grouping. */
export function isGroupingAdded(draft: Draft, id: string): boolean {
	return draft.has(keys.add(id));
}

/**
 * Removes the grouping in the draft, which takes its other changes, and the
 * questions' changes of their groups in it, out of the draft. A grouping that
 * the draft adds leaves the draft instead.
 */
export function removeGrouping(draft: Draft, id: string): void {
	const added = isGroupingAdded(draft, id);
	draft.unsetAll(of(id));
	leaveGrouping(draft, id);
	if (!added) draft.set(keys.remove(id), { edit: 'remove-grouping', id });
}

/** The grouping's name, as a field of the draft. A grouping that the draft adds has its name in the edit that adds it. */
export function groupingNameField(draft: Draft, id: string): DraftField<string> {
	return nameField(
		draft,
		keys.add(id),
		draft.field<string>(keys.name(id), {
			held: () => draft.held.groupings.find((g) => g.id === id)?.name ?? '',
			edit: (name) => ({ edit: 'grouping', id, set: { name: name.trim() } }),
			at: { item: 'grouping', id },
			name: 'name'
		})
	);
}

/** Puts a new group last in the grouping in the draft, and gives its id. */
export function addGroup(draft: Draft, grouping: string, name: string): string {
	const id = crypto.randomUUID();
	draft.set(keys.addGroup(grouping, id), { edit: 'add-group', id, grouping, name });
	return id;
}

/** Whether the draft adds the group. */
export function isGroupAdded(draft: Draft, grouping: string, id: string): boolean {
	return draft.has(keys.addGroup(grouping, id));
}

/**
 * Removes the group in the draft, which takes its other changes out of the
 * draft, and the questions out of it. A group that the draft adds leaves the
 * draft instead.
 */
export function removeGroup(draft: Draft, grouping: string, id: string): void {
	const added = isGroupAdded(draft, grouping, id);
	draft.unsetAll(ofGroup(grouping, id));
	leaveGroup(draft, grouping, id);
	if (!added) draft.set(keys.removeGroup(grouping, id), { edit: 'remove-group', id });
}

/** The group's name, as a field of the draft. A group that the draft adds has its name in the edit that adds it. */
export function groupNameField(draft: Draft, grouping: string, id: string): DraftField<string> {
	return nameField(
		draft,
		keys.addGroup(grouping, id),
		draft.field<string>(keys.groupName(grouping, id), {
			held: () =>
				draft.held.groupings.flatMap((g) => g.groups).find((g) => g.id === id)?.name ?? '',
			edit: (name) => ({ edit: 'group', id, set: { name: name.trim() } }),
			at: { item: 'group', id },
			name: 'name'
		})
	);
}

/**
 * An item's name as a field of the draft: in the edit under `add` where the
 * draft adds the item, and otherwise the field given.
 */
function nameField(draft: Draft, add: string, field: DraftField<string>): DraftField<string> {
	type Adding = Extract<Edit, { edit: 'add-grouping' | 'add-group' }>;
	const added = () => draft.value<Adding>(add);
	return {
		get value() {
			return added()?.name ?? field.value;
		},
		set value(name: string) {
			const edit = added();
			if (edit) draft.set(add, { ...edit, name: name.trim() }, { ...edit, name });
			else field.value = name;
		},
		get changed() {
			return field.changed;
		},
		get errors() {
			return field.errors;
		}
	};
}

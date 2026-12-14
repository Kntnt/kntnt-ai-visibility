import type { Draft, DraftField } from './draft.svelte.ts';
import { leaveGroup, leaveGrouping } from './questions.ts';
import type { Edit, HeldGroup, HeldGrouping } from '../../worker/settings/edits.ts';

// The changes to the groupings and their groups that Settings' Groupings
// section puts in the draft, each under a key of the grouping's own,
// `grouping:<id>.<change>`, and a group's under its grouping's,
// `grouping:<id>.group:<id>.<change>`, so that removing a grouping takes the
// changes to its groups out of the draft with it. A grouping or group added
// in the draft is one change, which removing it takes out again; one held
// and removed in the draft is shown until the draft is saved, and keeping it
// takes the removal out of the draft.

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

/**
 * The groupings to show: those held, in the order of the settings, removed
 * in the draft or not, and those that the draft adds, last, each as the
 * settings in the draft hold it, or else as held, with its groups likewise.
 */
export function shownGroupings(draft: Draft): HeldGrouping[] {
	const after = new Map(draft.after.groupings.map((g) => [g.id, g]));
	const held = new Set(draft.held.groupings.map((g) => g.id));
	return [
		...draft.held.groupings.map((g) => {
			const now = after.get(g.id);
			return now ? { ...now, groups: shownGroups(g.groups, now.groups) } : g;
		}),
		...draft.after.groupings.filter((g) => !held.has(g.id))
	];
}

/** The groups held, as the draft holds them, or else as held, and those that the draft adds, last. */
function shownGroups(held: HeldGroup[], after: HeldGroup[]): HeldGroup[] {
	const now = new Map(after.map((g) => [g.id, g]));
	const ids = new Set(held.map((g) => g.id));
	return [...held.map((g) => now.get(g.id) ?? g), ...after.filter((g) => !ids.has(g.id))];
}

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

/** Whether the draft removes the grouping. */
export function isGroupingRemoved(draft: Draft, id: string): boolean {
	return draft.has(keys.remove(id));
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

/** Takes the removal of the grouping out of the draft; the changes that removing it took out stay out. */
export function keepGrouping(draft: Draft, id: string): void {
	draft.unset(keys.remove(id));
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

/** Whether the draft removes the group. */
export function isGroupRemoved(draft: Draft, grouping: string, id: string): boolean {
	return draft.has(keys.removeGroup(grouping, id));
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

/** Takes the removal of the group out of the draft; the changes that removing it took out stay out. */
export function keepGroup(draft: Draft, grouping: string, id: string): void {
	draft.unset(keys.removeGroup(grouping, id));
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

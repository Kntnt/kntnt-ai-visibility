import type { Draft, DraftField } from './draft.svelte.ts';
import type { Edit, HeldTrackedBrand } from '../../worker/settings/edits.ts';

// The changes to the tracked brands that Settings' Tracked brands section
// puts in the draft, each under a key of the brand's own,
// `tracked-brand:<id>.<change>`, so that removing a brand takes every change
// of it out of the draft together, and making a competitor the own brand,
// under `own-brand`. A brand added in the draft is one change, which holds
// its fields.

type Adding = Extract<Edit, { edit: 'add-tracked-brand' }>;

/** The fields of a tracked brand that the draft changes. */
export type BrandFields = Pick<HeldTrackedBrand, 'name' | 'nameVariants'>;

/** The prefix of the keys of the tracked brand's changes in the draft. */
const of = (id: string) => `tracked-brand:${id}.`;
const keys = {
	add: (id: string) => `${of(id)}add`,
	field: (id: string, field: keyof BrandFields) => `${of(id)}${field}`,
	remove: (id: string) => `${of(id)}remove`,
	ownBrand: 'own-brand'
};

/** The tracked brands that the draft adds, in the order added, each with no domains yet. */
export function addedBrands(draft: Draft): HeldTrackedBrand[] {
	return draft.edits.flatMap((edit) =>
		edit.edit === 'add-tracked-brand'
			? [{ id: edit.id, name: edit.name, own: false, nameVariants: edit.nameVariants, domains: [] }]
			: []
	);
}

/** Puts a new tracked brand last in the draft, with its name as its name variant, and gives its id. */
export function addTrackedBrand(draft: Draft, name: string): string {
	const id = crypto.randomUUID();
	draft.set(keys.add(id), { edit: 'add-tracked-brand', id, name, nameVariants: [name] });
	return id;
}

/** Whether the draft adds the tracked brand. */
export function isAdded(draft: Draft, id: string): boolean {
	return draft.has(keys.add(id));
}

/** Whether the draft removes the tracked brand. */
export function isRemoved(draft: Draft, id: string): boolean {
	return draft.has(keys.remove(id));
}

/**
 * Removes the tracked brand in the draft, which takes its other changes out
 * of it. One that the draft adds leaves the draft instead.
 */
export function removeTrackedBrand(draft: Draft, id: string): void {
	const added = isAdded(draft, id);
	draft.unsetAll(of(id));
	if (draft.value<{ id: string }>(keys.ownBrand)?.id === id) draft.unset(keys.ownBrand);
	if (!added) draft.set(keys.remove(id), { edit: 'remove-tracked-brand', id });
}

/** Takes the removal of the tracked brand out of the draft. */
export function keepTrackedBrand(draft: Draft, id: string): void {
	draft.unset(keys.remove(id));
}

/**
 * Makes the tracked brand the own brand in the draft, and the own brand a
 * competitor. Where it is the own brand unless the draft makes another so,
 * the one held, or else the first one added, that is taken out of the draft.
 */
export function makeOwnBrand(draft: Draft, id: string): void {
	const own = draft.held.trackedBrands.find((b) => b.own)?.id ?? addedBrands(draft)[0]?.id;
	if (own === id) draft.unset(keys.ownBrand);
	else draft.set(keys.ownBrand, { edit: 'make-own-brand', id });
}

/**
 * A field of the tracked brand, as a field of the draft: of a brand held,
 * under a key of its own; of one that the draft adds, in the edit that adds
 * it, so that it is never a change of its own.
 */
export function brandField<K extends keyof BrandFields>(
	draft: Draft,
	brand: HeldTrackedBrand,
	field: K,
	same?: (a: BrandFields[K], b: BrandFields[K]) => boolean
): DraftField<BrandFields[K]> {
	const { id } = brand;
	const at = { item: 'tracked-brand', id } as const;
	const adding = () => draft.value<Adding>(keys.add(id));
	if (!adding()) {
		return draft.field<BrandFields[K]>(keys.field(id, field), {
			held: () => brand[field],
			edit: (value) => ({ edit: 'tracked-brand', id, set: { [field]: value } }),
			at,
			name: field,
			same
		});
	}
	return {
		get value() {
			return adding()?.[field] ?? brand[field];
		},
		set value(value: BrandFields[K]) {
			const edit = adding();
			if (edit) draft.set(keys.add(id), { ...edit, [field]: value });
		},
		changed: false,
		get errors() {
			return draft.errorsAt(at, field);
		}
	};
}

import type { Draft, DraftField } from './draft.svelte.ts';
import type { Edit, HeldTrackedBrand } from './edits.ts';

// The changes to the tracked brands that Settings' Tracked brands section
// puts in the draft, each under a key of the brand's own,
// `tracked-brand:<id>.<change>`, so that removing a brand takes every change
// of it out of the draft together, and making a competitor the own brand,
// under `own-brand`. A name variant added or removed is a change of its own,
// `tracked-brand:<id>.nameVariant:<name variant>`, so that a save keeps those
// that another session added or removed meanwhile. A brand added in the
// draft is one change, which holds its name and name variants.

type Adding = Extract<Edit, { edit: 'add-tracked-brand' }>;

/** The prefix of the keys of the tracked brand's changes in the draft. */
const of = (id: string) => `tracked-brand:${id}.`;
const keys = {
	add: (id: string) => `${of(id)}add`,
	name: (id: string) => `${of(id)}name`,
	nameVariant: (id: string, nameVariant: string) => `${of(id)}nameVariant:${nameVariant}`,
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
 * The name of the tracked brand, as a field of the draft: of a brand held,
 * under a key of its own; of one that the draft adds, in the edit that adds
 * it, so that it is never a change of its own.
 */
export function nameField(draft: Draft, brand: HeldTrackedBrand): DraftField<string> {
	const { id } = brand;
	const at = { item: 'tracked-brand', id } as const;
	const adding = () => draft.value<Adding>(keys.add(id));
	if (!adding()) {
		return draft.field<string>(keys.name(id), {
			held: () => brand.name,
			edit: (name) => ({ edit: 'tracked-brand', id, set: { name } }),
			at,
			name: 'name'
		});
	}
	return {
		get value() {
			return adding()?.name ?? brand.name;
		},
		set value(name: string) {
			const edit = adding();
			if (edit) draft.set(keys.add(id), { ...edit, name });
		},
		changed: false,
		get errors() {
			return draft.errorsAt(at, 'name');
		}
	};
}

/**
 * The tracked brand's name variants, as the draft gives them: of a brand
 * held, those held, less those the draft removes, and then those it adds, in
 * the order added; of one that the draft adds, those it is added with.
 */
export function nameVariantsOf(draft: Draft, brand: HeldTrackedBrand): string[] {
	const adding = draft.value<Adding>(keys.add(brand.id));
	if (adding) return adding.nameVariants;
	const ofBrand = draft.edits.filter(
		(edit) =>
			(edit.edit === 'add-name-variant' || edit.edit === 'remove-name-variant') &&
			edit.trackedBrand === brand.id
	);
	const removed = new Set(
		ofBrand.flatMap((edit) => (edit.edit === 'remove-name-variant' ? [edit.nameVariant] : []))
	);
	return [
		...brand.nameVariants.filter((variant) => !removed.has(variant)),
		...ofBrand.flatMap((edit) => (edit.edit === 'add-name-variant' ? [edit.nameVariant] : []))
	];
}

/** Whether the draft adds or removes a name variant of the tracked brand, which it holds. */
export function nameVariantsChanged(draft: Draft, brand: HeldTrackedBrand): boolean {
	return draft.edits.some(
		(edit) =>
			(edit.edit === 'add-name-variant' || edit.edit === 'remove-name-variant') &&
			edit.trackedBrand === brand.id
	);
}

/**
 * Adds a name variant to the tracked brand in the draft, unless it has it
 * already, or takes the removal of one held out of the draft.
 */
export function addNameVariant(draft: Draft, brand: HeldTrackedBrand, nameVariant: string): void {
	const adding = draft.value<Adding>(keys.add(brand.id));
	if (adding) {
		if (!adding.nameVariants.includes(nameVariant)) {
			const nameVariants = [...adding.nameVariants, nameVariant];
			draft.set(keys.add(brand.id), { ...adding, nameVariants });
		}
		return;
	}
	const key = keys.nameVariant(brand.id, nameVariant);
	if (brand.nameVariants.includes(nameVariant)) draft.unset(key);
	else draft.set(key, { edit: 'add-name-variant', trackedBrand: brand.id, nameVariant });
}

/**
 * Removes a name variant of the tracked brand in the draft, or takes the
 * draft's adding it out of the draft.
 */
export function removeNameVariant(
	draft: Draft,
	brand: HeldTrackedBrand,
	nameVariant: string
): void {
	const adding = draft.value<Adding>(keys.add(brand.id));
	if (adding) {
		const nameVariants = adding.nameVariants.filter((variant) => variant !== nameVariant);
		draft.set(keys.add(brand.id), { ...adding, nameVariants });
		return;
	}
	const key = keys.nameVariant(brand.id, nameVariant);
	if (!brand.nameVariants.includes(nameVariant)) draft.unset(key);
	else draft.set(key, { edit: 'remove-name-variant', trackedBrand: brand.id, nameVariant });
}

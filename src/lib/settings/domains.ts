import { patternFor } from '#lib/domain-patterns.ts';
import type { Draft, DraftField } from './draft.svelte.ts';
import type { Edit, HeldDomain } from '../../worker/settings/edits.ts';

// The changes to the tracked brands' domains that Settings' Tracked brands
// section puts in the draft, each under a key of the domain's own within its
// brand's, `tracked-brand:<brand id>.domain:<id>.<change>`, so that removing
// the brand takes them out of the draft with its own. A domain added in the
// draft is one change, which holds its pattern. A domain keeps its name: it
// is what the simple mode makes the pattern of, so another name is another
// domain, removed and added.

type Adding = Extract<Edit, { edit: 'add-domain' }>;

/** The prefix of the keys of the domain's changes in the draft. */
const of = (brand: string, id: string) => `tracked-brand:${brand}.domain:${id}.`;
const keys = {
	add: (brand: string, id: string) => `${of(brand, id)}add`,
	pattern: (brand: string, id: string) => `${of(brand, id)}pattern`,
	remove: (brand: string, id: string) => `${of(brand, id)}remove`
};

/** The domains that the draft adds to the tracked brand, in the order added. */
export function addedDomains(draft: Draft, brand: string): HeldDomain[] {
	return draft.edits.flatMap((edit) =>
		edit.edit === 'add-domain' && edit.trackedBrand === brand
			? [{ id: edit.id, name: edit.name, pattern: edit.pattern }]
			: []
	);
}

/**
 * Puts a new domain of the tracked brand in the draft, in lower case, with
 * the simple mode's default, the whole domain and its subdomains, and gives its id.
 */
export function addDomain(draft: Draft, brand: string, name: string): string {
	const id = crypto.randomUUID();
	const domain = name.toLowerCase();
	draft.set(keys.add(brand, id), {
		edit: 'add-domain',
		id,
		trackedBrand: brand,
		name: domain,
		pattern: patternFor(domain, { choice: 'subdomains' })
	});
	return id;
}

/** Whether the draft adds the domain. */
export function isAdded(draft: Draft, brand: string, id: string): boolean {
	return draft.has(keys.add(brand, id));
}

/** Whether the draft removes the domain. */
export function isRemoved(draft: Draft, brand: string, id: string): boolean {
	return draft.has(keys.remove(brand, id));
}

/**
 * Removes the domain in the draft, which takes its other changes out of it.
 * One that the draft adds leaves the draft instead.
 */
export function removeDomain(draft: Draft, brand: string, id: string): void {
	const added = isAdded(draft, brand, id);
	draft.unsetAll(of(brand, id));
	if (!added) draft.set(keys.remove(brand, id), { edit: 'remove-domain', id });
}

/** Takes the removal of the domain out of the draft. */
export function keepDomain(draft: Draft, brand: string, id: string): void {
	draft.unset(keys.remove(brand, id));
}

/**
 * The pattern of the domain, as a field of the draft: of a domain held, under
 * a key of its own; of one that the draft adds, in the edit that adds it, so
 * that it is never a change of its own.
 */
export function domainPattern(draft: Draft, brand: string, domain: HeldDomain): DraftField<string> {
	const { id } = domain;
	const at = { item: 'domain', id } as const;
	const adding = () => draft.value<Adding>(keys.add(brand, id));
	if (!adding()) {
		return draft.field<string>(keys.pattern(brand, id), {
			held: () => domain.pattern,
			edit: (pattern) => ({ edit: 'domain', id, set: { pattern } }),
			at,
			name: 'pattern'
		});
	}
	return {
		get value() {
			return adding()?.pattern ?? domain.pattern;
		},
		set value(pattern: string) {
			const edit = adding();
			if (edit) draft.set(keys.add(brand, id), { ...edit, pattern });
		},
		changed: false,
		get errors() {
			return draft.errorsAt(at, 'pattern');
		}
	};
}

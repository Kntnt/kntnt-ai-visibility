import type { Edit, ItemRef, SettingsError } from './edits.ts';

// The sections of Settings, which it shows one at a time, as the menu at its
// side chooses them. The address keeps the one chosen in its fragment, such
// as `/settings#questions`, so that a reload, the back button and a link keep
// it, and choosing one is no navigation: it loads nothing, and the draft
// stays. The menu marks the sections that hold the draft's changes and the
// errors its check finds, by the items each section shows, so that they can
// be found from any section.

/** The sections, by the fragment that chooses each, in the menu's order. */
export const sections = [
	'organisation',
	'schedule',
	'providers',
	'tracked-brands',
	'questions',
	'groupings',
	'users'
] as const;

export type Section = (typeof sections)[number];

/** The section that an address's fragment chooses, such as `#questions`, or the first, where it chooses none. */
export function sectionOf(hash: string): Section {
	return sections.find((section) => `#${section}` === hash) ?? sections[0];
}

/**
 * The section that shows the item each kind of edit changes: a domain with
 * its tracked brand, and a question's groups at the question. Settings makes
 * no edit of the order, which only a settings file gives.
 */
const ofEdit: Record<Edit['edit'], Section | undefined> = {
	organisation: 'organisation',
	'add-ending': 'organisation',
	'remove-ending': 'organisation',
	schedule: 'schedule',
	'add-provider': 'providers',
	provider: 'providers',
	'api-key': 'providers',
	'add-tracked-brand': 'tracked-brands',
	'tracked-brand': 'tracked-brands',
	'add-name-variant': 'tracked-brands',
	'remove-name-variant': 'tracked-brands',
	'make-own-brand': 'tracked-brands',
	'remove-tracked-brand': 'tracked-brands',
	'add-domain': 'tracked-brands',
	domain: 'tracked-brands',
	'remove-domain': 'tracked-brands',
	'add-question': 'questions',
	question: 'questions',
	'correct-question': 'questions',
	'reword-question': 'questions',
	'archive-question': 'questions',
	'bring-back-question': 'questions',
	'add-grouping': 'groupings',
	grouping: 'groupings',
	'remove-grouping': 'groupings',
	'add-group': 'groupings',
	group: 'groupings',
	'remove-group': 'groupings',
	order: undefined
};

/** The section that shows each kind of item that an error is at. */
const ofItem: Record<ItemRef['item'], Section> = {
	organisation: 'organisation',
	schedule: 'schedule',
	provider: 'providers',
	'tracked-brand': 'tracked-brands',
	domain: 'tracked-brands',
	question: 'questions',
	grouping: 'groupings',
	group: 'groupings'
};

/** The sections that show the items the draft's edits change. */
export function changedSections(edits: Edit[]): Set<Section> {
	return new Set(edits.flatMap(({ edit }) => ofEdit[edit] ?? []));
}

/** The sections that show the items the errors are at. */
export function sectionsWithErrors(errors: SettingsError[]): Set<Section> {
	return new Set(errors.map(({ at }) => ofItem[at.item]));
}

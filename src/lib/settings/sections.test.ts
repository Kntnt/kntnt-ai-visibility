import { expect, test } from 'vitest';
import { changedSections, sectionOf, sectionsWithErrors } from './sections.ts';

// The sections of Settings: which one an address chooses, and which hold the
// draft's changes and the errors that its check finds, as each section shows
// its items.

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

test('the address’s fragment chooses a section, and with none, or one that names none, the first is shown', () => {
	expect(sectionOf('#questions')).toBe('questions');
	expect(sectionOf('#tracked-brands')).toBe('tracked-brands');
	expect(sectionOf('#users')).toBe('users');
	expect(sectionOf('')).toBe('organisation');
	expect(sectionOf('#nothing')).toBe('organisation');
	expect(sectionOf('#Questions')).toBe('organisation');
});

test('a section holds changes where the draft changes an item it shows', () => {
	expect(changedSections([])).toEqual(new Set());
	expect(
		changedSections([
			// The endings are the organisation's.
			{ edit: 'add-ending', ending: 'es' },
			// A key is entered on its provider's card.
			{ edit: 'api-key', provider: 'claude', key: 'sk-a key' },
			// A domain is shown with its tracked brand.
			{ edit: 'domain', id: id(1), set: { pattern: '^https://example\\.com/' } },
			// A question's group is chosen at the question, not in Groupings.
			{ edit: 'question', id: id(2), set: { groups: { [id(3)]: id(4) } } }
		])
	).toEqual(new Set(['organisation', 'providers', 'tracked-brands', 'questions']));
	expect(
		changedSections([
			{ edit: 'schedule', set: { timesAWeek: 4 } },
			{ edit: 'remove-group', id: id(4) },
			{ edit: 'make-own-brand', id: id(5) }
		])
	).toEqual(new Set(['schedule', 'groupings', 'tracked-brands']));
});

test('a section holds errors where the check of the draft finds one at an item it shows', () => {
	expect(sectionsWithErrors([])).toEqual(new Set());
	expect(
		sectionsWithErrors([
			{ at: { item: 'organisation' }, field: 'name', problem: { problem: 'empty' } },
			{ at: { item: 'group', id: id(4) }, field: 'name', problem: { problem: 'empty' } },
			{ at: { item: 'domain', id: id(1) }, field: 'pattern', problem: { problem: 'empty' } }
		])
	).toEqual(new Set(['organisation', 'groupings', 'tracked-brands']));
	expect(
		sectionsWithErrors([
			{
				at: { item: 'provider', provider: 'claude' },
				field: 'model',
				problem: { problem: 'empty' }
			},
			{ at: { item: 'question', id: id(2) }, field: 'text', problem: { problem: 'empty' } },
			{ at: { item: 'schedule' }, field: 'timeOfDay', problem: { problem: 'empty' } }
		])
	).toEqual(new Set(['providers', 'questions', 'schedule']));
});

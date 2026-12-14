// The settings as the settings module knows them: each item by an id of its
// own, so that a name is a label that can change; and the edits of them
// (`edit-schema.ts`), applied here, with no database, to give the settings
// that saving them would leave. The browser applies them too, to show the
// settings that a draft would give.
import { correctionVerdict } from '#lib/correction-rule.ts';
import type { Problem } from '#lib/settings-errors.ts';
import type { QuestionStatus, Weekday } from '#lib/server/db/schema.ts';
import type { Edit, ProviderValues, ScheduleValues } from './edit-schema.ts';

export type { ActiveOrPaused, Edit, ProviderValues, ScheduleValues } from './edit-schema.ts';

/**
 * The settings an organisation holds, each item with its id, in the order of
 * the settings, the archived questions included. What has not been set yet
 * is empty, and the schedule null, as in an installation set up with `link`.
 */
export interface HeldSettings {
	organisation: HeldOrganisation;
	schedule: ScheduleValues | null;
	providers: ProviderSettings[];
	groupings: HeldGrouping[];
	trackedBrands: HeldTrackedBrand[];
	questions: HeldQuestion[];
}

/** How the organisation asks one provider. */
export interface ProviderSettings extends ProviderValues {
	/** The provider's name, such as `claude`. */
	provider: string;
}

export interface OrganisationValues {
	name: string;
	timeZone: string;
	/** Sorted. */
	endings: string[];
	/** As `YYYY-MM-DD`, or null for none. */
	measurementStart: string | null;
}

export interface HeldOrganisation extends OrganisationValues {
	id: string;
	/** Never changed by an edit. */
	slug: string;
}

export interface HeldGrouping {
	id: string;
	name: string;
	groups: HeldGroup[];
}

export interface HeldGroup {
	id: string;
	name: string;
}

export interface HeldTrackedBrand {
	id: string;
	name: string;
	own: boolean;
	/** Sorted. */
	nameVariants: string[];
	/** In the order of the settings. */
	domains: HeldDomain[];
}

export interface HeldDomain {
	id: string;
	/** In lower case. */
	name: string;
	pattern: string;
}

export interface HeldQuestion {
	id: string;
	text: string;
	status: QuestionStatus;
	/** The group it is in, by the id of each grouping it is in one of. */
	groups: Record<string, string>;
	/** The days of the week it is asked on; null for an archived question, and for one that gets new days as it is saved. */
	days: Weekday[] | null;
}

/** An item of the settings that an error or an edit is about. */
export type ItemRef =
	| { item: 'organisation' }
	| { item: 'schedule' }
	| { item: 'provider'; provider: string }
	| { item: 'grouping' | 'group' | 'tracked-brand' | 'domain' | 'question'; id: string };

/** A rule that the settings, or an edit of them, break, at an item and one of its fields. */
export interface SettingsError {
	at: ItemRef;
	field?: string;
	problem: Problem;
}

/**
 * An edit that can no longer be made, which a save leaves out: one that names
 * an item removed since it was made, or one to a question archived since, or
 * one that brings back a question that is no longer archived.
 */
export interface NotMade {
	edit: Edit;
	because: 'removed' | 'archived' | 'not-archived';
}

/** The settings that applying the edits would give, with what could not be applied. */
export interface Applied {
	after: HeldSettings;
	notMade: NotMade[];
	/** The rules that the edits break as they are applied, such as removing the own brand. */
	errors: SettingsError[];
}

/**
 * Applies the edits, in their order, to the settings, and gives the settings
 * they make, leaving the settings given as they were. `providers` are the
 * names of the providers the tool can ask.
 */
export function applyEdits(before: HeldSettings, edits: Edit[], providers: string[]): Applied {
	const after = structuredClone(before);
	const notMade: NotMade[] = [];
	const errors: SettingsError[] = [];
	const ids = new Set(idsIn(after));

	/** Whether the id given a new item is a UUID that no item has, which it then has. */
	const isNew = (id: string, at: ItemRef) => {
		if (/^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) && !ids.has(id)) {
			ids.add(id);
			return true;
		}
		errors.push({ at, field: 'id', problem: { problem: 'id' } });
		return false;
	};
	const groupOf = (id: string) => {
		for (const grouping of after.groupings) {
			const group = grouping.groups.find((g) => g.id === id);
			if (group) return { grouping, group };
		}
		return undefined;
	};
	const domainOf = (id: string) => {
		for (const brand of after.trackedBrands) {
			const domain = brand.domains.find((d) => d.id === id);
			if (domain) return { brand, domain };
		}
		return undefined;
	};
	const byId = <T extends { id: string }>(items: T[], id: string) =>
		items.find((item) => item.id === id);
	/** The question the edit is to, unless it can no longer be made. */
	const question = (edit: Edit & { id: string }) => {
		const found = byId(after.questions, edit.id);
		if (!found) notMade.push({ edit, because: 'removed' });
		else if (found.status === 'archived') notMade.push({ edit, because: 'archived' });
		else return found;
		return undefined;
	};

	for (const edit of edits) {
		switch (edit.edit) {
			case 'organisation':
				Object.assign(after.organisation, defined(edit.set));
				break;
			case 'add-ending':
				after.organisation.endings = withItem(after.organisation.endings, edit.ending);
				break;
			case 'remove-ending':
				after.organisation.endings = after.organisation.endings.filter((e) => e !== edit.ending);
				break;
			case 'schedule': {
				const set = defined(edit.set);
				if (after.schedule) Object.assign(after.schedule, set);
				else {
					const { timesAWeek, timeOfDay } = set;
					if (timesAWeek === undefined || timeOfDay === undefined) {
						for (const field of ['timesAWeek', 'timeOfDay'] as const) {
							if (set[field] === undefined) {
								errors.push({ at: { item: 'schedule' }, field, problem: { problem: 'missing' } });
							}
						}
					} else after.schedule = { timesAWeek, timeOfDay };
				}
				break;
			}
			case 'add-provider': {
				const at = { item: 'provider', provider: edit.provider } as const;
				if (!providers.includes(edit.provider)) {
					errors.push({
						at,
						field: 'provider',
						problem: { problem: 'unknown-provider', provider: edit.provider, providers }
					});
				} else if (after.providers.some((p) => p.provider === edit.provider)) {
					errors.push({
						at,
						field: 'provider',
						problem: { problem: 'provider-added', provider: edit.provider }
					});
				} else after.providers.push({ provider: edit.provider, ...edit.values });
				break;
			}
			case 'provider': {
				const provider = after.providers.find((p) => p.provider === edit.provider);
				if (!provider) notMade.push({ edit, because: 'removed' });
				else Object.assign(provider, defined(edit.set));
				break;
			}
			case 'api-key': {
				// The key itself is left out of what is given back.
				if (!after.providers.some((p) => p.provider === edit.provider)) {
					notMade.push({ edit: { ...edit, key: '' }, because: 'removed' });
				} else if (edit.key.trim() === '') {
					errors.push({
						at: { item: 'provider', provider: edit.provider },
						field: 'apiKey',
						problem: { problem: 'empty' }
					});
				}
				break;
			}
			case 'add-grouping':
				if (isNew(edit.id, { item: 'grouping', id: edit.id })) {
					after.groupings.push({ id: edit.id, name: edit.name, groups: [] });
				}
				break;
			case 'grouping': {
				const grouping = byId(after.groupings, edit.id);
				if (!grouping) notMade.push({ edit, because: 'removed' });
				else grouping.name = edit.set.name;
				break;
			}
			case 'remove-grouping': {
				if (!byId(after.groupings, edit.id)) notMade.push({ edit, because: 'removed' });
				else {
					after.groupings = after.groupings.filter((g) => g.id !== edit.id);
					for (const q of after.questions) delete q.groups[edit.id];
				}
				break;
			}
			case 'add-group': {
				const grouping = byId(after.groupings, edit.grouping);
				if (!grouping) notMade.push({ edit, because: 'removed' });
				else if (isNew(edit.id, { item: 'group', id: edit.id })) {
					grouping.groups.push({ id: edit.id, name: edit.name });
				}
				break;
			}
			case 'group': {
				const found = groupOf(edit.id);
				if (!found) notMade.push({ edit, because: 'removed' });
				else found.group.name = edit.set.name;
				break;
			}
			case 'remove-group': {
				const found = groupOf(edit.id);
				if (!found) notMade.push({ edit, because: 'removed' });
				else {
					found.grouping.groups = found.grouping.groups.filter((g) => g.id !== edit.id);
					for (const q of after.questions) {
						if (q.groups[found.grouping.id] === edit.id) delete q.groups[found.grouping.id];
					}
				}
				break;
			}
			case 'add-tracked-brand':
				if (isNew(edit.id, { item: 'tracked-brand', id: edit.id })) {
					after.trackedBrands.push({
						id: edit.id,
						name: edit.name,
						own: !after.trackedBrands.some((b) => b.own),
						nameVariants: [...edit.nameVariants].sort(),
						domains: []
					});
				}
				break;
			case 'tracked-brand': {
				const brand = byId(after.trackedBrands, edit.id);
				if (!brand) notMade.push({ edit, because: 'removed' });
				else brand.name = edit.set.name;
				break;
			}
			case 'add-name-variant':
			case 'remove-name-variant': {
				const brand = byId(after.trackedBrands, edit.trackedBrand);
				const variant = edit.nameVariant;
				if (!brand) notMade.push({ edit, because: 'removed' });
				else if (edit.edit === 'add-name-variant') {
					brand.nameVariants = withItem(brand.nameVariants, variant);
				} else brand.nameVariants = brand.nameVariants.filter((v) => v !== variant);
				break;
			}
			case 'make-own-brand': {
				const brand = byId(after.trackedBrands, edit.id);
				if (!brand) notMade.push({ edit, because: 'removed' });
				else for (const b of after.trackedBrands) b.own = b === brand;
				break;
			}
			case 'remove-tracked-brand': {
				const brand = byId(after.trackedBrands, edit.id);
				if (!brand) notMade.push({ edit, because: 'removed' });
				else if (brand.own) {
					errors.push({
						at: { item: 'tracked-brand', id: edit.id },
						problem: { problem: 'own-brand-removed' }
					});
				} else after.trackedBrands = after.trackedBrands.filter((b) => b !== brand);
				break;
			}
			case 'add-domain': {
				const brand = byId(after.trackedBrands, edit.trackedBrand);
				if (!brand) notMade.push({ edit, because: 'removed' });
				else if (isNew(edit.id, { item: 'domain', id: edit.id })) {
					brand.domains.push({ id: edit.id, name: edit.name.toLowerCase(), pattern: edit.pattern });
				}
				break;
			}
			case 'domain': {
				const found = domainOf(edit.id);
				if (!found) notMade.push({ edit, because: 'removed' });
				else found.domain.pattern = edit.set.pattern;
				break;
			}
			case 'remove-domain': {
				const found = domainOf(edit.id);
				if (!found) notMade.push({ edit, because: 'removed' });
				else found.brand.domains = found.brand.domains.filter((d) => d.id !== edit.id);
				break;
			}
			case 'add-question': {
				const groups = edit.groups.map(groupOf);
				if (groups.some((g) => g === undefined)) notMade.push({ edit, because: 'removed' });
				else if (isNew(edit.id, { item: 'question', id: edit.id })) {
					after.questions.push({
						id: edit.id,
						text: edit.text.trim(),
						status: edit.status,
						groups: Object.fromEntries(groups.map((g) => [g!.grouping.id, g!.group.id])),
						days: null
					});
				}
				break;
			}
			case 'question': {
				const q = question(edit);
				if (!q) break;
				const groups = Object.entries(edit.set.groups ?? {});
				const gone = groups.some(
					([grouping, group]) =>
						!byId(after.groupings, grouping) || (group !== null && !groupOf(group))
				);
				if (gone) {
					notMade.push({ edit, because: 'removed' });
					break;
				}
				if (edit.set.status) q.status = edit.set.status;
				for (const [grouping, group] of groups) {
					if (group === null) delete q.groups[grouping];
					else if (groupOf(group)!.grouping.id !== grouping) {
						errors.push({
							at: { item: 'question', id: q.id },
							field: 'groups',
							problem: { problem: 'group-of-another-grouping' }
						});
					} else q.groups[grouping] = group;
				}
				break;
			}
			case 'correct-question': {
				const q = question(edit);
				if (!q) break;
				const text = edit.text.trim();
				if (correctionVerdict(q.text, text) === 'outside' && !edit.moreThanACorrection) {
					errors.push({
						at: { item: 'question', id: q.id },
						field: 'moreThanACorrection',
						problem: { problem: 'more-than-a-correction' }
					});
				}
				q.text = text;
				break;
			}
			case 'reword-question': {
				const q = question(edit);
				if (!q || !isNew(edit.newId, { item: 'question', id: edit.newId })) break;
				const reworded: HeldQuestion = {
					id: edit.newId,
					text: edit.text.trim(),
					status: q.status,
					groups: { ...q.groups },
					days: null
				};
				// The new question takes its place, and it stays just after it,
				// archived, so that no other question moves.
				after.questions.splice(after.questions.indexOf(q), 0, reworded);
				Object.assign(q, { status: 'archived', days: null });
				break;
			}
			case 'archive-question': {
				const q = question(edit);
				if (q) Object.assign(q, { status: 'archived', days: null });
				break;
			}
			case 'bring-back-question': {
				const q = byId(after.questions, edit.id);
				if (!q) notMade.push({ edit, because: 'removed' });
				else if (q.status !== 'archived') notMade.push({ edit, because: 'not-archived' });
				else q.status = 'active';
				break;
			}
			case 'order': {
				after.providers = inOrder(after.providers, edit.providers, (p) => p.provider);
				after.groupings = inOrder(after.groupings, edit.groupings, (g) => g.id);
				for (const grouping of after.groupings) {
					grouping.groups = inOrder(grouping.groups, edit.groups?.[grouping.id], (g) => g.id);
				}
				after.trackedBrands = inOrder(after.trackedBrands, edit.trackedBrands, (b) => b.id);
				for (const brand of after.trackedBrands) {
					brand.domains = inOrder(brand.domains, edit.domains?.[brand.id], (d) => d.id);
				}
				after.questions = inOrder(after.questions, edit.questions, (q) => q.id);
				break;
			}
		}
	}
	return { after, notMade, errors };
}

/**
 * The API keys that the edits enter, by the settings' name for each
 * provider, the last for each, without the spaces around it, as a key is
 * pasted with.
 */
export function keysIn(edits: Edit[]): Record<string, string> {
	const keys: Record<string, string> = {};
	for (const edit of edits) if (edit.edit === 'api-key') keys[edit.provider] = edit.key.trim();
	return keys;
}

/** The ids of every item of the settings. */
export function idsIn(settings: HeldSettings): string[] {
	return [
		...settings.groupings.flatMap((g) => [g.id, ...g.groups.map((group) => group.id)]),
		...settings.trackedBrands.flatMap((b) => [b.id, ...b.domains.map((d) => d.id)]),
		...settings.questions.map((q) => q.id)
	];
}

/** The items, those named first, in the order named, and the others after them, in their order. */
function inOrder<T>(items: T[], named: string[] | undefined, key: (item: T) => string): T[] {
	if (!named) return items;
	const place = new Map(named.map((k, i) => [k, i]));
	const first = items.filter((item) => place.has(key(item)));
	first.sort((a, b) => place.get(key(a))! - place.get(key(b))!);
	return [...first, ...items.filter((item) => !place.has(key(item)))];
}

/** A sorted list with the item in it, in its place, once. */
function withItem(list: string[], item: string): string[] {
	return list.includes(item) ? list : [...list, item].sort();
}

/** The fields given a value, leaving out those left undefined. */
function defined<T extends object>(set: T): Partial<T> {
	return Object.fromEntries(
		Object.entries(set).filter(([, value]) => value !== undefined)
	) as Partial<T>;
}

// What a save changes in the settings, as the data of its change records,
// worked out between the settings before it and after it, item by item by id.
import type { ChangeData } from '#lib/change-records.ts';
import type { HeldQuestion, HeldSettings, ProviderValues } from '#lib/settings/edits.ts';
import { sameItems, sortBy } from './lists.ts';

/**
 * A change that a save makes but records nothing of, since it can't affect
 * the metrics: the organisation's name, the time zone while there is no
 * schedule, which the schedule's record gives when it is set, the order
 * of the settings, and a provider's API key, by its last four characters.
 */
export type Unrecorded =
	| { change: 'organisation-name'; before: string; after: string }
	| { change: 'time-zone'; before: string; after: string }
	| { change: 'order' }
	| { change: 'api-key'; provider: string; lastFour: string };

/** The changes from one set of settings to another, those that make change records and those that don't. */
export interface Changes {
	records: ChangeData[];
	unrecorded: Unrecorded[];
}

/**
 * The changes from the settings before a save to those after it. The items
 * are known by id, so that a new name is a rename, and the records are
 * listed by kind and then by name, as the settings file's import has always
 * printed them.
 */
export function changesBetween(before: HeldSettings, after: HeldSettings): Changes {
	const records: ChangeData[] = [];
	const unrecorded: Unrecorded[] = [];
	const add = (record: ChangeData) => records.push(record);

	if (before.organisation.name !== after.organisation.name) {
		unrecorded.push({
			change: 'organisation-name',
			before: before.organisation.name,
			after: after.organisation.name
		});
	}

	// The schedule, and the time zone its time of day is in. The settings are
	// made when the schedule is set, and the endings are set with them.
	const s = after.schedule;
	const b = before.schedule;
	const timeZone = after.organisation.timeZone;
	const timeZoneBefore = before.organisation.timeZone;
	const scheduleSet = s !== null && b === null;
	if (scheduleSet) add({ kind: 'schedule', change: 'set', after: { ...s, timeZone } });
	else if (s && b) {
		if (b.timesAWeek !== s.timesAWeek) {
			add({ kind: 'schedule', change: 'times-a-week', before: b.timesAWeek, after: s.timesAWeek });
		}
		if (b.timeOfDay !== s.timeOfDay) {
			add({ kind: 'schedule', change: 'time-of-day', before: b.timeOfDay, after: s.timeOfDay });
		}
		if (timeZoneBefore !== timeZone) {
			add({ kind: 'schedule', change: 'time-zone', before: timeZoneBefore, after: timeZone });
		}
	} else if (timeZoneBefore !== timeZone) {
		unrecorded.push({ change: 'time-zone', before: timeZoneBefore, after: timeZone });
	}

	const endings = after.organisation.endings;
	if (scheduleSet) add({ kind: 'endings', change: 'set', after: endings });
	else if (!sameItems(before.organisation.endings, endings)) {
		add({
			kind: 'endings',
			change: 'changed',
			before: before.organisation.endings,
			after: endings
		});
	}

	const start = after.organisation.measurementStart;
	const startBefore = before.organisation.measurementStart;
	if (start !== startBefore) {
		if (startBefore === null) add({ kind: 'measurement-start', change: 'set', after: start! });
		else if (start === null) {
			add({ kind: 'measurement-start', change: 'removed', before: startBefore });
		} else add({ kind: 'measurement-start', change: 'moved', before: startBefore, after: start });
	}

	for (const { provider, ...values } of sortBy(after.providers, (p) => p.provider)) {
		const item = { provider };
		const b = before.providers.find((x) => x.provider === provider);
		if (!b) {
			add({ kind: 'provider', change: 'added', item, after: values });
			continue;
		}
		for (const field of Object.keys(providerChanges) as (keyof ProviderValues)[]) {
			if (b[field] === values[field]) continue;
			const change = providerChanges[field];
			add({ kind: 'provider', change, item, before: b[field], after: values[field] } as ChangeData);
		}
	}

	for (const g of sortBy(after.groupings, (g) => g.name)) {
		const b = before.groupings.find((x) => x.id === g.id);
		const grouping = g.name;
		if (!b) {
			const groups = g.groups.map((group) => group.name).sort();
			add({ kind: 'grouping', change: 'added', item: { grouping }, after: groups });
			continue;
		}
		if (b.name !== g.name) {
			add({
				kind: 'grouping',
				change: 'renamed',
				item: { grouping: b.name },
				before: b.name,
				after: g.name
			});
		}
		for (const group of sortBy(g.groups, (x) => x.name)) {
			const was = b.groups.find((x) => x.id === group.id);
			if (!was)
				add({ kind: 'grouping', change: 'group-added', item: { grouping, group: group.name } });
			else if (was.name !== group.name) {
				add({
					kind: 'grouping',
					change: 'group-renamed',
					item: { grouping, group: was.name },
					before: was.name,
					after: group.name
				});
			}
		}
		for (const group of sortBy(b.groups, (x) => x.name)) {
			if (!g.groups.some((x) => x.id === group.id)) {
				add({ kind: 'grouping', change: 'group-removed', item: { grouping, group: group.name } });
			}
		}
	}
	for (const b of sortBy(before.groupings, (g) => g.name)) {
		if (!after.groupings.some((g) => g.id === b.id)) {
			add({ kind: 'grouping', change: 'removed', item: { grouping: b.name } });
		}
	}

	// The own brand swapped with a competitor, both there before and after, is one change.
	const ownBefore = before.trackedBrands.find((brand) => brand.own);
	const ownAfter = after.trackedBrands.find((brand) => brand.own);
	const swapped =
		ownBefore &&
		ownAfter &&
		ownBefore.id !== ownAfter.id &&
		after.trackedBrands.some((brand) => brand.id === ownBefore.id) &&
		before.trackedBrands.some((brand) => brand.id === ownAfter.id);
	for (const brand of sortBy(after.trackedBrands, (brand) => brand.name)) {
		const b = before.trackedBrands.find((x) => x.id === brand.id);
		const item = { trackedBrand: brand.name };
		if (!b) {
			add({
				kind: 'tracked-brand',
				change: 'added',
				item,
				after: { own: brand.own, nameVariants: brand.nameVariants }
			});
		} else {
			if (b.name !== brand.name) {
				add({
					kind: 'tracked-brand',
					change: 'renamed',
					item: { trackedBrand: b.name },
					before: b.name,
					after: brand.name
				});
			}
			if (swapped && brand.id === ownAfter.id) {
				const former = after.trackedBrands.find((x) => x.id === ownBefore.id)!;
				add({
					kind: 'tracked-brand',
					change: 'own-swapped',
					before: former.name,
					after: brand.name
				});
			} else if (!swapped && b.own !== brand.own) {
				add({ kind: 'tracked-brand', change: 'own', item, before: b.own, after: brand.own });
			}
			for (const v of brand.nameVariants.filter((x) => !b.nameVariants.includes(x))) {
				add({ kind: 'tracked-brand', change: 'name-variant-added', item, after: v });
			}
			for (const v of b.nameVariants.filter((x) => !brand.nameVariants.includes(x))) {
				add({ kind: 'tracked-brand', change: 'name-variant-removed', item, before: v });
			}
		}
		for (const d of brand.domains) {
			const bd = b?.domains.find((x) => x.id === d.id);
			const ofDomain = { trackedBrand: brand.name, domain: d.name };
			if (!bd) add({ kind: 'domain', change: 'added', item: ofDomain, after: d.pattern });
			else if (bd.pattern !== d.pattern) {
				add({
					kind: 'domain',
					change: 'pattern',
					item: ofDomain,
					before: bd.pattern,
					after: d.pattern
				});
			}
		}
		for (const d of b?.domains ?? []) {
			if (!brand.domains.some((x) => x.id === d.id)) {
				add({
					kind: 'domain',
					change: 'removed',
					item: { trackedBrand: brand.name, domain: d.name }
				});
			}
		}
	}
	for (const b of sortBy(before.trackedBrands, (brand) => brand.name)) {
		if (!after.trackedBrands.some((brand) => brand.id === b.id)) {
			add({ kind: 'tracked-brand', change: 'removed', item: { trackedBrand: b.name } });
		}
	}

	const groupingName = new Map(after.groupings.map((g) => [g.id, g.name]));
	// Each group by its name after, or before for one removed.
	const groupName = new Map(
		[...before.groupings, ...after.groupings].flatMap((g) => g.groups.map((x) => [x.id, x.name]))
	);
	const groupsAfter = new Set(after.groupings.flatMap((g) => g.groups.map((x) => x.id)));
	const groupsOf = (q: HeldQuestion) =>
		Object.values(q.groups)
			.map((id) => groupName.get(id)!)
			.sort();
	for (const q of sortBy(after.questions, (q) => q.text)) {
		const b = before.questions.find((x) => x.id === q.id);
		if (q.status === 'archived') {
			if (b && b.status !== 'archived') {
				add({ kind: 'question', change: 'archived', item: { question: b.text } });
			}
			continue;
		}
		const item = { question: q.text };
		if (!b || b.status === 'archived') {
			add({
				kind: 'question',
				change: b ? 'brought-back' : 'added',
				item,
				after: { status: q.status, groups: groupsOf(q) }
			});
			continue;
		}
		if (b.text !== q.text) {
			add({
				kind: 'question',
				change: 'corrected',
				item: { question: b.text },
				before: b.text,
				after: q.text
			});
		}
		if (b.status !== q.status) {
			add({ kind: 'question', change: q.status === 'paused' ? 'paused' : 'resumed', item });
		}
		// The groups it was in that are still there, against those it is in now.
		const was = Object.entries(b.groups).filter(([, group]) => groupsAfter.has(group));
		for (const grouping of sortBy(
			[...new Set([...was.map(([g]) => g), ...Object.keys(q.groups)])],
			(id) => groupingName.get(id)!
		)) {
			const from = was.find(([g]) => g === grouping)?.[1];
			const to = q.groups[grouping];
			if (from === to) continue;
			const inGrouping = { question: q.text, grouping: groupingName.get(grouping)! };
			if (from && to) {
				add({
					kind: 'question',
					change: 'moved',
					item: inGrouping,
					before: groupName.get(from)!,
					after: groupName.get(to)!
				});
			} else if (to) {
				add({ kind: 'question', change: 'put-in', item: inGrouping, after: groupName.get(to)! });
			} else {
				add({
					kind: 'question',
					change: 'taken-out',
					item: inGrouping,
					before: groupName.get(from!)!
				});
			}
		}
	}

	if (!sameOrder(before, after)) unrecorded.push({ change: 'order' });
	return { records, unrecorded };
}

/** What changed, as a provider's change record says, by the field of its settings that changed. */
const providerChanges = {
	switchedOn: 'switched-on',
	model: 'model',
	effort: 'effort',
	webSearch: 'web-search',
	country: 'country',
	longestAnswer: 'longest-answer'
} as const satisfies Record<keyof ProviderValues, string>;

/**
 * Whether a change affects what counts as a hit, so that the hits must be
 * worked out again: a change to the tracked brands, their name variants or
 * domains, or the endings. A rename and a swap of the own brand do not.
 */
export function affectsHits(record: ChangeData): boolean {
	if (record.kind === 'tracked-brand') {
		return (
			record.change !== 'renamed' && record.change !== 'own-swapped' && record.change !== 'own'
		);
	}
	return record.kind === 'domain' || record.kind === 'endings';
}

/**
 * Whether the items both sets of settings hold are in the same order in each.
 * A new item that goes last, or an item removed, changes no order.
 */
function sameOrder(before: HeldSettings, after: HeldSettings): boolean {
	const order = (a: { id: string }[], b: { id: string }[]) => {
		const both = (items: { id: string }[], others: { id: string }[]) =>
			items.filter((i) => others.some((o) => o.id === i.id)).map((i) => i.id);
		return JSON.stringify(both(a, b)) === JSON.stringify(both(b, a));
	};
	const providers = (s: HeldSettings) => s.providers.map((p) => ({ id: p.provider }));
	const groups = (s: HeldSettings) => s.groupings.flatMap((g) => g.groups);
	const domains = (s: HeldSettings) => s.trackedBrands.flatMap((b) => b.domains);
	return (
		order(providers(before), providers(after)) &&
		order(before.groupings, after.groupings) &&
		order(groups(before), groups(after)) &&
		order(before.trackedBrands, after.trackedBrands) &&
		order(domains(before), domains(after)) &&
		order(before.questions, after.questions)
	);
}

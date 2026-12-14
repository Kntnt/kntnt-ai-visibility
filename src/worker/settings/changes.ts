// What importing a settings file changes, as the data of its change records.
import type { ChangeData } from '#lib/change-records.ts';
import { byName, normalised, type Settings } from './settings.ts';

/**
 * A change to the settings: one that can affect the metrics, as the data of
 * its change record, or one that cannot, which gets none, in English words.
 */
export type Change = ChangeData | { kind: null; description: string };

/**
 * The settings the database is to hold after importing a file. What the file
 * leaves out is kept, so that nothing is lost: a provider is switched off, and
 * a question is archived, keeping its groups that are still there. Those come
 * after the providers and questions the file gives, in their order before.
 */
export function afterImport(before: Settings | undefined, file: Settings): Settings {
	if (!before) return file;

	const groupingAfter = groupingsByGroup(file);
	const groupingBefore = groupingsByGroup(before);
	const inFile = <T>(items: T[], key: (item: T) => string) => {
		const keys = new Set(items.map(key));
		return (item: T) => keys.has(key(item));
	};
	const providerInFile = inFile(file.providers, (p) => p.provider);
	const questionInFile = inFile(file.questions, (q) => q.text);

	return normalised({
		...file,
		providers: [
			...file.providers,
			...before.providers
				.filter((p) => !providerInFile(p))
				.map((p) => ({ ...p, switchedOn: false }))
		],
		questions: [
			...file.questions,
			...before.questions
				.filter((q) => !questionInFile(q))
				.map((q) => ({
					...q,
					status: 'archived' as const,
					groups: q.groups.filter((g) => groupingAfter.get(g) === groupingBefore.get(g))
				}))
		]
	});
}

/**
 * The changes from one set of settings to another, which holds every provider
 * and question of the first, as `afterImport` gives it, listed by name. The
 * order of the settings is no change.
 */
export function changesBetween(
	settingsBefore: Settings | undefined,
	settingsAfter: Settings
): Change[] {
	const before = settingsBefore && byName(settingsBefore);
	const after = byName(settingsAfter);
	const changes: Change[] = [];
	const add = (change: Change) => changes.push(change);

	if (before && before.organisation.name !== after.organisation.name) {
		add({
			kind: null,
			description: `Organisation renamed from "${before.organisation.name}" to "${after.organisation.name}".`
		});
	}

	const s = after.schedule;
	const timeZone = after.organisation.timeZone;
	if (!before) {
		add({ kind: 'schedule', change: 'set', after: { ...s, timeZone } });
	} else {
		const b = before.schedule;
		if (b.timesAWeek !== s.timesAWeek) {
			add({ kind: 'schedule', change: 'times-a-week', before: b.timesAWeek, after: s.timesAWeek });
		}
		if (b.timeOfDay !== s.timeOfDay) {
			add({ kind: 'schedule', change: 'time-of-day', before: b.timeOfDay, after: s.timeOfDay });
		}
		if (before.organisation.timeZone !== timeZone) {
			add({
				kind: 'schedule',
				change: 'time-zone',
				before: before.organisation.timeZone,
				after: timeZone
			});
		}
	}

	const endings = after.organisation.endings;
	if (!before) {
		add({ kind: 'endings', change: 'set', after: endings });
	} else if (!sameItems(before.organisation.endings, endings)) {
		add({
			kind: 'endings',
			change: 'changed',
			before: before.organisation.endings,
			after: endings
		});
	}

	const start = after.organisation.measurementStart;
	const startBefore = before?.organisation.measurementStart ?? null;
	if (start !== startBefore) {
		if (startBefore === null) add({ kind: 'measurement-start', change: 'set', after: start! });
		else if (start === null) {
			add({ kind: 'measurement-start', change: 'removed', before: startBefore });
		} else add({ kind: 'measurement-start', change: 'moved', before: startBefore, after: start });
	}

	for (const p of after.providers) {
		const b = before?.providers.find((x) => x.provider === p.provider);
		const item = { provider: p.provider };
		if (!b) {
			const { switchedOn, model, effort, webSearch, country, longestAnswer } = p;
			const settings = { switchedOn, model, effort, webSearch, country, longestAnswer };
			add({ kind: 'provider', change: 'added', item, after: settings });
			continue;
		}
		if (b.switchedOn !== p.switchedOn) {
			add({
				kind: 'provider',
				change: 'switched-on',
				item,
				before: b.switchedOn,
				after: p.switchedOn
			});
		}
		if (b.model !== p.model) {
			add({ kind: 'provider', change: 'model', item, before: b.model, after: p.model });
		}
		if (b.effort !== p.effort) {
			add({ kind: 'provider', change: 'effort', item, before: b.effort, after: p.effort });
		}
		if (b.webSearch !== p.webSearch) {
			add({
				kind: 'provider',
				change: 'web-search',
				item,
				before: b.webSearch,
				after: p.webSearch
			});
		}
		if (b.country !== p.country) {
			add({ kind: 'provider', change: 'country', item, before: b.country, after: p.country });
		}
		if (b.longestAnswer !== p.longestAnswer) {
			add({
				kind: 'provider',
				change: 'longest-answer',
				item,
				before: b.longestAnswer,
				after: p.longestAnswer
			});
		}
	}

	for (const g of after.groupings) {
		const b = before?.groupings.find((x) => x.name === g.name);
		const grouping = g.name;
		if (!b) {
			add({ kind: 'grouping', change: 'added', item: { grouping }, after: g.groups });
			continue;
		}
		for (const group of g.groups.filter((x) => !b.groups.includes(x))) {
			add({ kind: 'grouping', change: 'group-added', item: { grouping, group } });
		}
		for (const group of b.groups.filter((x) => !g.groups.includes(x))) {
			add({ kind: 'grouping', change: 'group-removed', item: { grouping, group } });
		}
	}
	for (const b of before?.groupings ?? []) {
		if (!after.groupings.some((g) => g.name === b.name)) {
			add({ kind: 'grouping', change: 'removed', item: { grouping: b.name } });
		}
	}

	for (const c of after.trackedBrands) {
		const b = before?.trackedBrands.find((x) => x.name === c.name);
		const item = { trackedBrand: c.name };
		if (!b) {
			add({
				kind: 'tracked-brand',
				change: 'added',
				item,
				after: { own: c.own, nameVariants: c.nameVariants }
			});
		} else {
			if (b.own !== c.own) {
				add({ kind: 'tracked-brand', change: 'own', item, before: b.own, after: c.own });
			}
			for (const v of c.nameVariants.filter((x) => !b.nameVariants.includes(x))) {
				add({ kind: 'tracked-brand', change: 'name-variant-added', item, after: v });
			}
			for (const v of b.nameVariants.filter((x) => !c.nameVariants.includes(x))) {
				add({ kind: 'tracked-brand', change: 'name-variant-removed', item, before: v });
			}
		}
		for (const d of c.domains) {
			const bd = b?.domains.find((x) => x.name === d.name);
			const ofDomain = { trackedBrand: c.name, domain: d.name };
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
			if (!c.domains.some((x) => x.name === d.name)) {
				add({
					kind: 'domain',
					change: 'removed',
					item: { trackedBrand: c.name, domain: d.name }
				});
			}
		}
	}
	for (const b of before?.trackedBrands ?? []) {
		if (!after.trackedBrands.some((c) => c.name === b.name)) {
			add({ kind: 'tracked-brand', change: 'removed', item: { trackedBrand: b.name } });
		}
	}

	const groupingAfter = groupingsByGroup(after);
	const groupingBefore = before ? groupingsByGroup(before) : new Map<string, string>();
	for (const q of after.questions) {
		const b = before?.questions.find((x) => x.text === q.text);
		const item = { question: q.text };
		if (q.status === 'archived') {
			if (b && b.status !== 'archived') add({ kind: 'question', change: 'archived', item });
			continue;
		}
		if (!b || b.status === 'archived') {
			add({
				kind: 'question',
				change: b ? 'brought-back' : 'added',
				item,
				after: { status: q.status, groups: q.groups }
			});
			continue;
		}
		if (b.status !== q.status) {
			add({ kind: 'question', change: q.status === 'paused' ? 'paused' : 'resumed', item });
		}
		// The groups it was in that are still in the same grouping, against those it is in now.
		const was = new Map(
			b.groups
				.filter((g) => groupingAfter.get(g) === groupingBefore.get(g))
				.map((g) => [groupingAfter.get(g)!, g])
		);
		const is = new Map(q.groups.map((g) => [groupingAfter.get(g)!, g]));
		for (const grouping of new Set([...was.keys(), ...is.keys()])) {
			const from = was.get(grouping);
			const to = is.get(grouping);
			if (from === to) continue;
			const inGrouping = { question: q.text, grouping };
			if (from && to) {
				add({ kind: 'question', change: 'moved', item: inGrouping, before: from, after: to });
			} else if (to) {
				add({ kind: 'question', change: 'put-in', item: inGrouping, after: to });
			} else {
				add({ kind: 'question', change: 'taken-out', item: inGrouping, before: from! });
			}
		}
	}

	return changes;
}

/** Whether two sorted lists hold the same items. */
function sameItems(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((item, i) => item === b[i]);
}

/** The grouping of each group, by the group's name, which is unique in an organisation. */
function groupingsByGroup(settings: Settings): Map<string, string> {
	return new Map(settings.groupings.flatMap((g) => g.groups.map((name) => [name, g.name])));
}

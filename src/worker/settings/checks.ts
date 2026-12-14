// The rules for an organisation's settings, which a save checks the items it
// changes by, as the import has checked a settings file. The patterns of
// the values are shared with the settings file's own checks.
import { isDay } from '#lib/days.ts';
import { isTimeZone } from '#lib/server/clock.ts';
import type { Problem } from '#lib/settings-errors.ts';
import type { Provider } from '../providers.ts';
import type { HeldSettings, ItemRef, SettingsError } from './edits.ts';

/** Letters as the analysis takes them: letters of any alphabet, each with its combining marks. */
export const ending = /^(?:\p{L}\p{M}*)+$/u;

export const timeOfDay = /^([01]\d|2[0-3]):[0-5]\d$/;

export const country = /^[A-Z]{2}$/;

/** A domain alone, with no scheme and no path. */
export const domainName = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,}$/i;

/** Why a pattern does not compile as a regular expression, or undefined if it does. */
export function compileError(pattern: string): string | undefined {
	try {
		new RegExp(pattern, 'u');
		return undefined;
	} catch (error) {
		return (error as Error).message;
	}
}

/** The endings given more than once, compared as the analysis compares them: ignoring case, in NFC. */
export function endingsTwice(endings: string[]): string[] {
	return duplicates(endings.map((e) => e.normalize('NFC').toLowerCase()));
}

/** The items given more than once. */
export function duplicates(items: string[]): string[] {
	return [...new Set(items.filter((item, i) => items.indexOf(item) !== i))];
}

/**
 * The rules that the settings after a save break, in the items and fields
 * that the save changes from the settings before it, so that a rule an item
 * broke before does not stop a save that leaves it alone.
 */
export function checkSettings(
	before: HeldSettings,
	after: HeldSettings,
	providers: Record<string, Provider>
): SettingsError[] {
	const errors: SettingsError[] = [];
	const report = (at: ItemRef, field: string | undefined, problem: Problem) =>
		errors.push({ at, ...(field === undefined ? {} : { field }), problem });
	const changed = <T>(a: T | undefined, b: T) => JSON.stringify(a) !== JSON.stringify(b);
	const byId = <T extends { id: string }>(items: T[]) => new Map(items.map((i) => [i.id, i]));
	const notEmpty = (at: ItemRef, field: string, text: string) => {
		if (text.trim() === '') report(at, field, { problem: 'empty' });
	};

	const org = { item: 'organisation' } as const;
	const o = after.organisation;
	const ob = before.organisation;
	if (o.name !== ob.name) notEmpty(org, 'name', o.name);
	if (o.timeZone !== ob.timeZone && !isTimeZone(o.timeZone)) {
		report(org, 'timeZone', { problem: 'time-zone' });
	}
	if (changed(ob.endings, o.endings)) {
		for (const e of o.endings)
			if (!ending.test(e)) report(org, 'endings', { problem: 'ending', ending: e });
		for (const e of endingsTwice(o.endings)) {
			report(org, 'endings', { problem: 'ending-twice', ending: e });
		}
	}
	if (o.measurementStart !== ob.measurementStart && o.measurementStart !== null) {
		if (!isDay(o.measurementStart)) report(org, 'measurementStart', { problem: 'day' });
	}

	const s = after.schedule;
	if (s && changed(before.schedule ?? undefined, s)) {
		const at = { item: 'schedule' } as const;
		if (!Number.isInteger(s.timesAWeek) || s.timesAWeek < 1 || s.timesAWeek > 7) {
			report(at, 'timesAWeek', { problem: 'times-a-week' });
		}
		if (!timeOfDay.test(s.timeOfDay)) report(at, 'timeOfDay', { problem: 'time-of-day' });
	}

	for (const p of after.providers) {
		const b = before.providers.find((x) => x.provider === p.provider);
		if (!changed(b, p)) continue;
		// Switching a provider off needs nothing else of its settings.
		if (b && !changed({ ...b, switchedOn: false }, p)) continue;
		const at = { item: 'provider', provider: p.provider } as const;
		notEmpty(at, 'model', p.model);
		notEmpty(at, 'effort', p.effort);
		if (p.country !== null && !country.test(p.country))
			report(at, 'country', { problem: 'country' });
		if (!Number.isInteger(p.longestAnswer) || p.longestAnswer < 1) {
			report(at, 'longestAnswer', { problem: 'longest-answer' });
		}
		for (const message of providers[p.provider]?.checkSettings(p) ?? []) {
			report(at, undefined, { problem: 'provider', message });
		}
	}

	const groupingsBefore = byId(before.groupings);
	const groupsBefore = byId(before.groupings.flatMap((g) => g.groups));
	const allGroups = after.groupings.flatMap((g) => g.groups);
	for (const g of after.groupings) {
		const b = groupingsBefore.get(g.id);
		const at = { item: 'grouping', id: g.id } as const;
		if (b?.name !== g.name) {
			notEmpty(at, 'name', g.name);
			if (after.groupings.some((x) => x !== g && x.name === g.name)) {
				report(at, 'name', { problem: 'name-taken', name: g.name });
			}
		}
		if (changed(b?.groups, g.groups) && g.groups.length === 0) {
			report(at, 'groups', { problem: 'no-groups' });
		}
		for (const group of g.groups) {
			if (groupsBefore.get(group.id)?.name === group.name) continue;
			const groupAt = { item: 'group', id: group.id } as const;
			notEmpty(groupAt, 'name', group.name);
			// A group's name is unique among all the groups of the organisation.
			if (allGroups.some((x) => x !== group && x.name === group.name)) {
				report(groupAt, 'name', { problem: 'name-taken', name: group.name });
			}
		}
	}

	const brandsBefore = byId(before.trackedBrands);
	const domainsBefore = byId(before.trackedBrands.flatMap((b) => b.domains));
	for (const brand of after.trackedBrands) {
		const b = brandsBefore.get(brand.id);
		const at = { item: 'tracked-brand', id: brand.id } as const;
		if (b?.name !== brand.name) {
			notEmpty(at, 'name', brand.name);
			if (after.trackedBrands.some((x) => x !== brand && x.name === brand.name)) {
				report(at, 'name', { problem: 'name-taken', name: brand.name });
			}
		}
		if (changed(b?.nameVariants, brand.nameVariants)) {
			if (brand.nameVariants.length === 0)
				report(at, 'nameVariants', { problem: 'no-name-variants' });
			if (brand.nameVariants.some((v) => v.trim() === '')) {
				report(at, 'nameVariants', { problem: 'empty' });
			}
			for (const v of duplicates(brand.nameVariants)) {
				report(at, 'nameVariants', { problem: 'name-variant-twice', nameVariant: v });
			}
		}
		for (const d of brand.domains) {
			const db = domainsBefore.get(d.id);
			const domainAt = { item: 'domain', id: d.id } as const;
			if (!db) {
				if (!domainName.test(d.name)) report(domainAt, 'name', { problem: 'domain' });
				if (brand.domains.some((x) => x !== d && x.name === d.name)) {
					report(domainAt, 'name', { problem: 'name-taken', name: d.name });
				}
			}
			if (db?.pattern !== d.pattern) {
				const reason = compileError(d.pattern);
				if (reason) report(domainAt, 'pattern', { problem: 'pattern', reason });
			}
		}
	}

	const questionsBefore = byId(before.questions);
	for (const q of after.questions) {
		if (questionsBefore.get(q.id)?.text === q.text) continue;
		const at = { item: 'question', id: q.id } as const;
		notEmpty(at, 'text', q.text);
		const other = after.questions.find((x) => x !== q && x.text === q.text);
		if (other) {
			report(at, 'text', {
				problem: other.status === 'archived' ? 'archived-question-taken' : 'question-taken'
			});
		}
	}

	return errors;
}

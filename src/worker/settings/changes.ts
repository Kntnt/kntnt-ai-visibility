// What importing a settings file changes, in words an administrator reads.
import type { ChangeKind } from '#lib/server/db/schema.ts';
import { count, list } from '#lib/server/words.ts';
import { byName, normalised, type ProviderSettings, type Settings } from './settings.ts';

export interface Change {
	description: string;
	/** Set for a change that can affect the metrics, which gets a change record. */
	kind?: ChangeKind;
}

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
	const add = (description: string, kind?: ChangeKind) => changes.push({ description, kind });

	if (before && before.organisation.name !== after.organisation.name) {
		add(`Organisation renamed from "${before.organisation.name}" to "${after.organisation.name}".`);
	}

	const s = after.schedule;
	if (!before) {
		add(
			`Schedule set: ${count(s.timesAWeek, 'time')} a week, at ${s.timeOfDay} in the time zone ${after.organisation.timeZone}.`,
			'schedule'
		);
	} else {
		const b = before.schedule;
		if (b.timesAWeek !== s.timesAWeek) {
			add(`Times a week changed from ${b.timesAWeek} to ${s.timesAWeek}.`, 'schedule');
		}
		if (b.timeOfDay !== s.timeOfDay) {
			add(`Time of day changed from ${b.timeOfDay} to ${s.timeOfDay}.`, 'schedule');
		}
		if (before.organisation.timeZone !== after.organisation.timeZone) {
			add(
				`Time zone changed from ${before.organisation.timeZone} to ${after.organisation.timeZone}.`,
				'schedule'
			);
		}
	}

	const endings = after.organisation.endings;
	if (!before) {
		add(`Endings set: ${describeEndings(endings)}.`, 'endings');
	} else if (!sameItems(before.organisation.endings, endings)) {
		add(
			`Endings changed from ${describeEndings(before.organisation.endings)} to ${describeEndings(endings)}.`,
			'endings'
		);
	}

	const start = after.organisation.measurementStart;
	const startBefore = before?.organisation.measurementStart ?? null;
	if (start !== startBefore) {
		if (startBefore === null) add(`Measurement start set: ${start}.`, 'measurement-start');
		else if (start === null) add(`Measurement start removed: ${startBefore}.`, 'measurement-start');
		else add(`Measurement start moved from ${startBefore} to ${start}.`, 'measurement-start');
	}

	for (const p of after.providers) {
		const b = before?.providers.find((x) => x.provider === p.provider);
		const changed = (what: string) => add(`Provider ${p.provider}: ${what}.`, 'provider');
		if (!b) {
			add(`Provider added: ${describeProvider(p)}.`, 'provider');
			continue;
		}
		if (b.switchedOn !== p.switchedOn) changed(`switched ${p.switchedOn ? 'on' : 'off'}`);
		if (b.model !== p.model) changed(`model changed from ${b.model} to ${p.model}`);
		if (b.effort !== p.effort) changed(`effort changed from ${b.effort} to ${p.effort}`);
		if (b.webSearch !== p.webSearch) changed(`web search switched ${p.webSearch ? 'on' : 'off'}`);
		if (b.country !== p.country) {
			changed(`country changed from ${b.country ?? 'none'} to ${p.country ?? 'none'}`);
		}
		if (b.longestAnswer !== p.longestAnswer) {
			changed(
				`longest answer changed from ${tokens(b.longestAnswer)} to ${tokens(p.longestAnswer)}`
			);
		}
	}

	for (const g of after.groupings) {
		const b = before?.groupings.find((x) => x.name === g.name);
		if (!b) {
			add(`Grouping added: ${g.name}, with the groups ${list(g.groups)}.`, 'grouping');
			continue;
		}
		for (const name of g.groups.filter((x) => !b.groups.includes(x))) {
			add(`Group added to ${g.name}: ${name}.`, 'grouping');
		}
		for (const name of b.groups.filter((x) => !g.groups.includes(x))) {
			add(`Group removed from ${g.name}: ${name}.`, 'grouping');
		}
	}
	for (const b of before?.groupings ?? []) {
		if (!after.groupings.some((g) => g.name === b.name))
			add(`Grouping removed: ${b.name}.`, 'grouping');
	}

	for (const c of after.trackedBrands) {
		const b = before?.trackedBrands.find((x) => x.name === c.name);
		if (!b) {
			const own = c.own ? ', the own brand' : '';
			add(
				`Tracked brand added: ${c.name}${own}, with the name variants ${list(quoted(c.nameVariants))}.`,
				'tracked-brand'
			);
		} else {
			if (b.own !== c.own) {
				add(
					c.own ? `${c.name} is now the own brand.` : `${c.name} is no longer the own brand.`,
					'tracked-brand'
				);
			}
			for (const v of c.nameVariants.filter((x) => !b.nameVariants.includes(x))) {
				add(`Name variant added to ${c.name}: "${v}".`, 'tracked-brand');
			}
			for (const v of b.nameVariants.filter((x) => !c.nameVariants.includes(x))) {
				add(`Name variant removed from ${c.name}: "${v}".`, 'tracked-brand');
			}
		}
		for (const d of c.domains) {
			const bd = b?.domains.find((x) => x.name === d.name);
			if (!bd) add(`Domain added to ${c.name}: ${d.name}, with the pattern ${d.pattern}`, 'domain');
			else if (bd.pattern !== d.pattern) {
				add(`Pattern for ${d.name} changed from ${bd.pattern} to ${d.pattern}`, 'domain');
			}
		}
		for (const d of b?.domains ?? []) {
			if (!c.domains.some((x) => x.name === d.name)) {
				add(`Domain removed from ${c.name}: ${d.name}.`, 'domain');
			}
		}
	}
	for (const b of before?.trackedBrands ?? []) {
		if (!after.trackedBrands.some((c) => c.name === b.name)) {
			add(`Tracked brand removed: ${b.name}.`, 'tracked-brand');
		}
	}

	const groupingAfter = groupingsByGroup(after);
	const groupingBefore = before ? groupingsByGroup(before) : new Map<string, string>();
	for (const q of after.questions) {
		const b = before?.questions.find((x) => x.text === q.text);
		const text = `"${q.text}"`;
		if (q.status === 'archived') {
			if (b && b.status !== 'archived') add(`Question archived: ${text}`, 'question');
			continue;
		}
		if (!b || b.status === 'archived') {
			const again = b ? ' again' : '';
			const paused = q.status === 'paused' ? ', paused' : '';
			const groups = q.groups.length > 0 ? `, in ${list(q.groups)}` : '';
			add(`Question added${again}${paused}${groups}: ${text}`, 'question');
			continue;
		}
		if (b.status !== q.status) {
			add(`Question ${q.status === 'paused' ? 'paused' : 'resumed'}: ${text}`, 'question');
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
			if (from && to) {
				add(`Question moved from ${from} to ${to}, in ${grouping}: ${text}`, 'question');
			} else if (to) {
				add(`Question put in ${to}, in ${grouping}: ${text}`, 'question');
			} else {
				add(`Question taken out of ${from}, in ${grouping}: ${text}`, 'question');
			}
		}
	}

	return changes;
}

function describeProvider(p: ProviderSettings): string {
	return [
		p.provider,
		p.switchedOn ? 'switched on' : 'switched off',
		`model ${p.model}`,
		`effort ${p.effort}`,
		`web search ${p.webSearch ? 'on' : 'off'}`,
		p.country ? `country ${p.country}` : 'no country',
		`longest answer ${tokens(p.longestAnswer)}`
	].join(', ');
}

function describeEndings(endings: string[]): string {
	return endings.length > 0 ? list(quoted(endings)) : 'none';
}

/** Whether two sorted lists hold the same items. */
function sameItems(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((item, i) => item === b[i]);
}

/** The grouping of each group, by the group's name, which is unique in an organisation. */
function groupingsByGroup(settings: Settings): Map<string, string> {
	return new Map(settings.groupings.flatMap((g) => g.groups.map((name) => [name, g.name])));
}

const tokens = (n: number) => count(n, 'token');
const quoted = (items: string[]) => items.map((item) => `"${item}"`);

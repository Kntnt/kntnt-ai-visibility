// The settings an organisation holds, written out as a settings file that the
// import reads, and that changes nothing when it is imported again.
import { timeIn } from '#lib/server/clock.ts';
import type { HeldSettings, ScheduleValues } from '#lib/settings/edits.ts';

/** What a settings file must give, which `import` refuses one without. */
export type Required = 'schedule' | 'own-brand';

/** Settings that a settings file can be written of, which have a schedule and an own brand. */
export type Writable = HeldSettings & { schedule: ScheduleValues };

/**
 * The settings, if a settings file that `import` takes can be written of
 * them, or else what they lack that a file must give, as settings that
 * Settings builds may, until they are done.
 */
export function writable(settings: HeldSettings): { settings: Writable } | { lacking: Required[] } {
	const { schedule } = settings;
	const own = settings.trackedBrands.some((b) => b.own);
	if (schedule && own) return { settings: { ...settings, schedule } };
	return {
		lacking: [...(schedule ? [] : ['schedule' as const]), ...(own ? [] : ['own-brand' as const])]
	};
}

/**
 * The settings as the lines of a settings file, written at the time given:
 * every item in the order of the settings, the tracked brands, groupings and
 * groups with their ids, and the archived questions left out, so that an
 * import keeps them archived. A question's groups are named in the order of
 * the groupings. No API key is written, since the settings hold none.
 */
export function settingsFileOf(settings: Writable, writtenAt: Date): string[] {
	const { organisation: o, schedule: s } = settings;
	const lines = [
		`# The settings of ${o.name} (${o.slug}), as the settings command wrote them`,
		`# at ${timeIn(o.timeZone, writtenAt)}, ${o.timeZone} time. Import them with import <file>,`,
		'# which sets the settings to what the file says.',
		'#',
		'# The tracked brands, groupings and groups carry the ids the tool knows them',
		'# by, so that a new name given here renames the item, which keeps what it',
		'# holds. The ids are optional: an item without one is known by its name, and',
		'# a new item needs none. A question is known by its text, and has no id.',
		'#',
		'# The archived questions are left out, and stay archived. No API key is written.',
		'',
		'[organisation]',
		`slug = ${string(o.slug)}`,
		`name = ${string(o.name)}`,
		`time_zone = ${string(o.timeZone)}`,
		`endings = ${strings(o.endings)}`
	];
	if (o.measurementStart !== null) lines.push(`measurement_start = ${string(o.measurementStart)}`);

	lines.push('', '[schedule]', `times_a_week = ${s.timesAWeek}`);
	lines.push(`time_of_day = ${string(s.timeOfDay)}`);

	for (const p of settings.providers) {
		lines.push('', '[[providers]]', `provider = ${string(p.provider)}`);
		lines.push(`switched_on = ${p.switchedOn}`, `model = ${string(p.model)}`);
		lines.push(`effort = ${string(p.effort)}`, `web_search = ${p.webSearch}`);
		if (p.country !== null) lines.push(`country = ${string(p.country)}`);
		lines.push(`longest_answer = ${p.longestAnswer}`);
	}

	for (const g of settings.groupings) {
		lines.push('', '[[groupings]]', `id = ${string(g.id)}`, `name = ${string(g.name)}`);
		lines.push('groups = [');
		g.groups.forEach((group, i) => {
			const comma = i < g.groups.length - 1 ? ',' : '';
			lines.push(`  { id = ${string(group.id)}, name = ${string(group.name)} }${comma}`);
		});
		lines.push(']');
	}

	for (const b of settings.trackedBrands) {
		lines.push('', '[[tracked_brands]]', `id = ${string(b.id)}`, `name = ${string(b.name)}`);
		if (b.own) lines.push('own = true');
		lines.push(`name_variants = ${strings(b.nameVariants)}`);
		for (const d of b.domains) {
			lines.push('', '[[tracked_brands.domains]]', `domain = ${string(d.name)}`);
			lines.push(`pattern = ${string(d.pattern)}`);
		}
	}

	const groupName = new Map(
		settings.groupings.flatMap((g) => g.groups.map((group) => [group.id, group.name]))
	);
	for (const q of settings.questions) {
		if (q.status === 'archived') continue;
		lines.push('', '[[questions]]', `text = ${string(q.text)}`);
		const groups = settings.groupings.flatMap((g) => {
			const group = q.groups[g.id];
			return group === undefined ? [] : [groupName.get(group)!];
		});
		if (groups.length > 0) lines.push(`groups = ${strings(groups)}`);
		if (q.status === 'paused') lines.push('paused = true');
	}
	return lines;
}

/**
 * A string in TOML: in single quotes, in which a backslash is just a
 * backslash, where it holds one and single quotes can hold it, as a pattern
 * mostly can; otherwise in double quotes, with escapes.
 */
function string(text: string): string {
	if (text.includes('\\') && !text.includes("'") && ![...text].some(isControl)) return `'${text}'`;
	return JSON.stringify(text).replaceAll('\u007f', '\\u007f');
}

/** Whether a character is a control character, which only a string in double quotes can hold, as an escape. */
function isControl(character: string): boolean {
	const code = character.codePointAt(0)!;
	return (code < 0x20 && code !== 0x09) || code === 0x7f;
}

function strings(texts: string[]): string {
	return `[${texts.map(string).join(', ')}]`;
}

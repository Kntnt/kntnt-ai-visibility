// Building blocks of an organisation's settings file, for the tests. A test
// puts together the parts it needs, or takes a whole file from `settingsFile`.

export interface OrganisationOptions {
	slug?: string;
	name?: string;
	timeZone?: string;
	/** Left out of the file when not given. */
	endings?: string[];
	/** As `YYYY-MM-DD`; left out of the file when not given. */
	measurementStart?: string;
}

export interface ScheduleOptions {
	timesAWeek?: number;
	timeOfDay?: string;
}

/**
 * A whole settings file: the organisation and its schedule, by default
 * `example` in London with every question asked every day at 06:00, its own
 * brand, and the parts given, such as providers and questions.
 */
export function settingsFile(
	options: OrganisationOptions & ScheduleOptions = {},
	...parts: string[]
): string {
	return [
		organisationSettings(options),
		scheduleSettings(options),
		brand('Example Ltd', ['Example Ltd'], { own: true }),
		...parts
	].join('');
}

export function organisationSettings({
	slug = 'example',
	name = 'Example Ltd',
	timeZone = 'Europe/London',
	endings,
	measurementStart
}: OrganisationOptions = {}): string {
	return `
[organisation]
slug = "${slug}"
name = "${name}"
time_zone = "${timeZone}"
${endings ? `endings = ${JSON.stringify(endings)}\n` : ''}${
		measurementStart ? `measurement_start = "${measurementStart}"\n` : ''
	}`;
}

export function scheduleSettings({ timesAWeek = 7, timeOfDay = '06:00' }: ScheduleOptions = {}) {
	return `
[schedule]
times_a_week = ${timesAWeek}
time_of_day = "${timeOfDay}"
`;
}

/**
 * A provider's settings, switched on, with web search, from the country GB.
 * The values given are TOML, and replace those; undefined leaves a key out.
 */
export function provider(name: string, values: Record<string, string | undefined> = {}): string {
	const settings: Record<string, string | undefined> = {
		provider: `"${name}"`,
		switched_on: 'true',
		model: `"${name}-model"`,
		effort: '"medium"',
		web_search: 'true',
		country: '"GB"',
		longest_answer: '16000',
		...values
	};
	const lines = Object.entries(settings).flatMap(([key, value]) =>
		value === undefined ? [] : [`${key} = ${value}`]
	);
	return `\n[[providers]]\n${lines.join('\n')}\n`;
}

/** A question, with more lines of TOML for it, such as `paused = true`. */
export function question(text: string, more = ''): string {
	return `
[[questions]]
text = "${text}"
${more}
`;
}

/** Groupings, each with its groups. */
export function groupings(declared: Record<string, string[]>): string {
	return Object.entries(declared)
		.map(
			([name, groups]) => `\n[[groupings]]\nname = "${name}"\ngroups = ${JSON.stringify(groups)}\n`
		)
		.join('');
}

/**
 * A grouping with its groups, each a name, or a name with an id, and the
 * grouping's id if one is given.
 */
export function grouping(
	name: string,
	groups: (string | { id: string; name: string })[],
	{ id }: { id?: string } = {}
): string {
	const items = groups.map((g) =>
		typeof g === 'string' ? JSON.stringify(g) : `{ id = "${g.id}", name = "${g.name}" }`
	);
	return `
[[groupings]]
${id === undefined ? '' : `id = "${id}"\n`}name = "${name}"
groups = [${items.join(', ')}]
`;
}

/** A tracked brand, a competitor unless it is said to be the own brand, with an id if one is given. */
export function brand(
	name: string,
	nameVariants: string[],
	{ own = false, id }: { own?: boolean; id?: string } = {}
): string {
	return `
[[tracked_brands]]
${id === undefined ? '' : `id = "${id}"\n`}name = "${name}"
own = ${own}
name_variants = ${JSON.stringify(nameVariants)}
`;
}

/**
 * A domain of the tracked brand before it in the file, with the pattern
 * the import proposes unless one is given.
 */
export function domain(name: string, pattern?: string): string {
	return `
[[tracked_brands.domains]]
domain = "${name}"
${pattern === undefined ? '' : `pattern = ${JSON.stringify(pattern)}\n`}`;
}

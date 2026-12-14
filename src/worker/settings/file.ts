// Reads an organisation's settings file: TOML, checked with Zod, then checked as a whole.
import { parse } from 'smol-toml';
import { z } from 'zod';
import type { Provider } from '../providers.ts';
import { isDay } from '#lib/days.ts';
import { domainName, patternFor } from '#lib/domain-patterns.ts';
import { isTimeZone } from '#lib/server/clock.ts';
import { list } from '#lib/server/words.ts';
import { problemInWords } from '#lib/settings-errors.ts';
import { compileError, duplicates, ending, endingsTwice, timeOfDay } from './checks.ts';
import { normalised, type ProviderSettings, type Settings } from './settings.ts';

/** The settings in a file, or every error in it, each saying where it is. */
export type ParsedFile = { settings: Settings; errors?: never } | { errors: string[] };

/**
 * Reads a settings file. Each part of it is checked on its own, and then
 * against the others, so that one mistake does not hide another.
 */
export function parseSettingsFile(text: string, providers: Record<string, Provider>): ParsedFile {
	let toml: Record<string, unknown>;
	try {
		toml = parse(text);
	} catch (error) {
		return { errors: [(error as Error).message.trim()] };
	}

	const errors: string[] = [];
	const error: Report = (path, message) => errors.push(`${where(path)}: ${message}`);

	if (Array.isArray(toml.providers)) {
		toml.providers.forEach((p: unknown, i) => {
			if (isTable(p)) renameOldKeys(p, renamedInProvider, ['providers', i], error);
		});
	}
	renameOldKeys(toml, renamedInFile, [], error);

	const unknown = Object.keys(toml).filter((key) => !(key in sections));
	if (unknown.length > 0) error([], unknownKeys(unknown));

	const read = <K extends keyof File>(key: K): File[K] | undefined => {
		const result = sections[key].safeParse(toml[key], { error: message });
		if (result.success) return result.data as File[K];
		for (const issue of result.error.issues) error([key, ...issue.path], issue.message);
		return undefined;
	};

	const file = {
		organisation: read('organisation'),
		schedule: read('schedule'),
		providers: read('providers'),
		groupings: read('groupings'),
		tracked_brands: read('tracked_brands'),
		questions: read('questions')
	};
	if (file.organisation) checkOrganisation(file.organisation, error);
	if (file.providers) checkProviders(file.providers, providers, error);
	const groupingOf = file.groupings && checkGroupings(file.groupings, error);
	if (file.tracked_brands) checkTrackedBrands(file.tracked_brands, error);
	checkIds(file.groupings ?? [], file.tracked_brands ?? [], error);
	if (file.questions) checkQuestions(file.questions, groupingOf, error);

	if (errors.length > 0) return { errors };
	return { settings: toSettings(file as File) };
}

/** Reports an error at a place in the file. */
type Report = (path: PropertyKey[], message: string) => void;

/** The keys of earlier releases at the top of the file, each with the key that replaced it. */
const renamedInFile = { tracked_companies: 'tracked_brands' };

/** The keys of earlier releases in a provider's table, each with the key that replaced it. */
const renamedInProvider = { location: 'country' };

/**
 * Reports each key of an earlier release in the table as an error that names
 * its new key, so that a file of an earlier release is never imported. Its
 * value is read under the new key, unless that is given too, so that the
 * file's other errors are found as well.
 */
function renameOldKeys(
	table: Record<string, unknown>,
	renamed: Record<string, string>,
	path: PropertyKey[],
	error: Report
): void {
	for (const [old, now] of Object.entries(renamed)) {
		if (!(old in table)) continue;
		error([...path, old], `The key is now called "${now}". Rename it.`);
		if (!(now in table)) table[now] = table[old];
		delete table[old];
	}
}

function isTable(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const name = z.string().refine((s) => s.trim() !== '', 'Must not be empty.');

/** The id of an item, which the `settings` command writes, so that a new name makes a rename. */
const id = z
	.string()
	.refine((s) => s.trim() !== '', 'Must not be empty.')
	.optional();

/** A group: its name, or a table of its name and its id. */
const group = z.union([name, z.strictObject({ id, name })], {
	error:
		'Give the group\'s name in quotes, such as "Leeds", or a table with its id and name, such as { id = "…", name = "Leeds" }.'
});

/** The parts of a settings file. */
const sections = {
	organisation: z.strictObject({
		slug: z
			.string()
			.regex(
				/^[a-z0-9]+(-[a-z0-9]+)*$/,
				'Give lower-case letters and digits, with single hyphens between them, such as "example-ltd".'
			),
		name,
		time_zone: z
			.string()
			.refine(isTimeZone, 'There is no such time zone. Give one such as "Europe/London".'),
		endings: z.array(z.string().regex(ending, 'Give letters only, such as "s".')).default(['s']),
		measurement_start: z
			.string()
			.refine(isDay, 'Give a date as YYYY-MM-DD, such as "2027-01-01".')
			.optional()
	}),
	schedule: z.strictObject({
		times_a_week: z.int().min(1).max(7),
		time_of_day: z.string().regex(timeOfDay, 'Give the time as HH:MM, such as "06:00".')
	}),
	providers: z
		.array(
			z.strictObject({
				provider: z.string(),
				switched_on: z.boolean(),
				model: name,
				effort: name,
				web_search: z.boolean(),
				// Checked by the provider's adapter, which knows whether it takes one.
				country: z.string().optional(),
				longest_answer: z.int().min(1)
			})
		)
		.default([]),
	groupings: z.array(z.strictObject({ id, name, groups: z.array(group).min(1) })).default([]),
	tracked_brands: z
		.array(
			z.strictObject({
				id,
				name,
				own: z.boolean().default(false),
				name_variants: z.array(name).min(1),
				domains: z
					.array(
						z.strictObject({
							domain: z
								.string()
								.regex(
									domainName,
									'Give the domain alone, such as "example.com", with no "https://" and no path.'
								),
							pattern: z.string().optional()
						})
					)
					.default([])
			})
		)
		.default([]),
	questions: z
		.array(
			z.strictObject({
				text: z.string().refine((s) => s.trim() !== '', 'Must not be empty.'),
				groups: z.array(z.string()).default([]),
				paused: z.boolean().default(false)
			})
		)
		.default([])
};

type File = { [K in keyof typeof sections]: z.infer<(typeof sections)[K]> };

function checkOrganisation(organisation: File['organisation'], error: Report): void {
	for (const ending of endingsTwice(organisation.endings)) {
		error(['organisation', 'endings'], `The ending "${ending}" is given more than once.`);
	}
}

function checkProviders(
	list: File['providers'],
	providers: Record<string, Provider>,
	error: Report
): void {
	const seen = new Set<string>();
	list.forEach((p, i) => {
		const provider = providers[p.provider];
		if (!provider) {
			const known = Object.keys(providers).join(', ');
			error(
				['providers', i, 'provider'],
				`There is no provider "${p.provider}". The providers are: ${known}.`
			);
		} else if (seen.has(p.provider)) {
			error(['providers', i, 'provider'], `The provider "${p.provider}" is given more than once.`);
		} else {
			for (const problem of provider.checkSettings(toProviderSettings(p))) {
				error(['providers', i], problemInWords(problem, 'en'));
			}
		}
		seen.add(p.provider);
	});
}

/** Checks the groupings, and returns the grouping of each group, by the group's name. */
function checkGroupings(groupings: File['groupings'], error: Report): Map<string, string> {
	const seen = new Set<string>();
	const groupingOf = new Map<string, string>();
	groupings.forEach((g, i) => {
		if (seen.has(g.name)) {
			error(['groupings', i, 'name'], `The grouping "${g.name}" is declared more than once.`);
		}
		seen.add(g.name);
		for (const group of g.groups.map(groupName)) {
			const other = groupingOf.get(group);
			if (other === undefined) groupingOf.set(group, g.name);
			else if (other === g.name) {
				error(['groupings', i, 'groups'], `The group "${group}" is declared more than once.`);
			} else {
				error(
					['groupings', i, 'groups'],
					`The group "${group}" is declared in the grouping "${other}" too. A group's name must be unique.`
				);
			}
		}
	});
	return groupingOf;
}

/** Checks that no id is given to more than one item, of any kind. */
function checkIds(
	groupings: File['groupings'],
	brands: File['tracked_brands'],
	error: Report
): void {
	const given = [
		...groupings.flatMap((g, i) => [
			{ id: g.id, at: ['groupings', i] },
			...g.groups.map((x, j) => ({
				id: typeof x === 'string' ? undefined : x.id,
				at: ['groupings', i, 'groups', j]
			}))
		]),
		...brands.map((c, i) => ({ id: c.id, at: ['tracked_brands', i] }))
	];
	const seen = new Set<string>();
	for (const { id, at } of given) {
		if (id === undefined) continue;
		if (seen.has(id)) error([...at, 'id'], `The id "${id}" is given more than once.`);
		seen.add(id);
	}
}

/** A group's name, whether the file gives the name alone or with an id. */
function groupName(group: File['groupings'][number]['groups'][number]): string {
	return typeof group === 'string' ? group : group.name;
}

function checkTrackedBrands(brands: File['tracked_brands'], error: Report): void {
	const own = brands.filter((c) => c.own).map((c) => `"${c.name}"`);
	if (own.length === 0) {
		error(['tracked_brands'], 'There is no own brand. Mark one with own = true.');
	} else if (own.length > 1) {
		error(
			['tracked_brands'],
			`There is more than one own brand: ${list(own)}. Mark only one with own = true.`
		);
	}

	const seen = new Set<string>();
	brands.forEach((c, i) => {
		if (seen.has(c.name)) {
			error(
				['tracked_brands', i, 'name'],
				`The tracked brand "${c.name}" is given more than once.`
			);
		}
		seen.add(c.name);
		for (const variant of duplicates(c.name_variants)) {
			error(
				['tracked_brands', i, 'name_variants'],
				`The name variant "${variant}" is given more than once.`
			);
		}
		for (const domain of duplicates(c.domains.map((d) => d.domain.toLowerCase()))) {
			error(['tracked_brands', i, 'domains'], `The domain "${domain}" is given more than once.`);
		}
		c.domains.forEach((d, j) => {
			const problem = d.pattern === undefined ? undefined : compileError(d.pattern);
			if (problem) {
				error(
					['tracked_brands', i, 'domains', j, 'pattern'],
					`The pattern does not compile: ${problem}.`
				);
			}
		});
	});
}

/** Checks the questions, and their groups against the groupings if those could be read. */
function checkQuestions(
	questions: File['questions'],
	groupingOf: Map<string, string> | undefined,
	error: Report
): void {
	const seen = new Set<string>();
	questions.forEach((q, i) => {
		const text = q.text.trim();
		if (seen.has(text)) error(['questions', i, 'text'], 'The question is given more than once.');
		seen.add(text);
		if (!groupingOf) return;

		const inGrouping = new Map<string, string>();
		for (const group of q.groups) {
			const grouping = groupingOf.get(group);
			if (grouping === undefined) {
				error(['questions', i, 'groups'], `The group "${group}" is not declared in any grouping.`);
				continue;
			}
			const other = inGrouping.get(grouping);
			if (other === group) {
				error(['questions', i, 'groups'], `The group "${group}" is given more than once.`);
			} else if (other !== undefined) {
				error(
					['questions', i, 'groups'],
					`The question is in two groups of the grouping "${grouping}": "${other}" and "${group}".`
				);
			}
			inGrouping.set(grouping, group);
		}
	});
}

function toSettings(file: File): Settings {
	return normalised({
		organisation: {
			slug: file.organisation.slug,
			name: file.organisation.name,
			timeZone: file.organisation.time_zone,
			endings: file.organisation.endings,
			measurementStart: file.organisation.measurement_start ?? null
		},
		schedule: {
			timesAWeek: file.schedule.times_a_week,
			timeOfDay: file.schedule.time_of_day
		},
		providers: file.providers.map(toProviderSettings),
		groupings: file.groupings.map((g) => ({
			...(g.id === undefined ? {} : { id: g.id }),
			name: g.name,
			groups: g.groups.map(groupName),
			groupIds: Object.fromEntries(
				g.groups.flatMap((x) =>
					typeof x === 'string' || x.id === undefined ? [] : [[x.name, x.id]]
				)
			)
		})),
		trackedBrands: file.tracked_brands.map((c) => ({
			...(c.id === undefined ? {} : { id: c.id }),
			name: c.name,
			own: c.own,
			nameVariants: c.name_variants,
			domains: c.domains.map((d) => {
				const name = d.domain.toLowerCase();
				return { name, pattern: d.pattern ?? proposedPattern(name) };
			})
		})),
		questions: file.questions.map((q) => ({
			text: q.text.trim(),
			status: q.paused ? 'paused' : 'active',
			groups: q.groups
		}))
	});
}

function toProviderSettings(p: File['providers'][number]): ProviderSettings {
	return {
		provider: p.provider,
		switchedOn: p.switched_on,
		model: p.model,
		effort: p.effort,
		webSearch: p.web_search,
		country: p.country ?? null,
		longestAnswer: p.longest_answer
	};
}

/**
 * The pattern a domain gets when the file gives none: links to the domain and
 * all its subdomains, over HTTP or HTTPS, as the simple mode's default.
 */
export function proposedPattern(domain: string): string {
	return patternFor(domain, { choice: 'subdomains' });
}

/** Where in the file a path points, such as `questions[3].groups`, counting from 1. */
export function where(path: PropertyKey[]): string {
	if (path.length === 0) return 'The file';
	return path
		.map((key, i) =>
			typeof key === 'number' ? `[${key + 1}]` : i === 0 ? String(key) : `.${String(key)}`
		)
		.join('');
}

/** Zod's messages, in the words of a settings file. */
function message(issue: z.core.$ZodRawIssue): string | undefined {
	switch (issue.code) {
		case 'invalid_type':
			if (issue.input === undefined) return 'Missing.';
			return `Expected ${typeNames[issue.expected] ?? issue.expected}.`;
		case 'unrecognized_keys':
			return unknownKeys(issue.keys);
		case 'too_small':
			return issue.origin === 'array' ? 'Give at least one.' : `Must be at least ${issue.minimum}.`;
		case 'too_big':
			return `Must be at most ${issue.maximum}.`;
		default:
			return undefined;
	}
}

function unknownKeys(keys: string[]): string {
	return `Unknown ${keys.length > 1 ? 'keys' : 'key'} ${list(keys.map((k) => `"${k}"`))}.`;
}

const typeNames: Record<string, string> = {
	string: 'a string in quotes',
	boolean: 'true or false',
	int: 'a whole number',
	number: 'a whole number',
	array: 'a list',
	object: 'a table'
};

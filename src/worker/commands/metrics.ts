import { parseArgs } from 'node:util';
import { dayBefore, dayIn, isDay } from '#lib/server/clock.ts';
import {
	UnknownGroupError,
	workOutMetrics,
	type CompanyValue,
	type Value,
	type Values
} from '#lib/server/metrics.ts';
import { count, list, percent, percentRange } from '#lib/server/words.ts';
import { CommandError, findOrganisation, type Command } from '../command.ts';

const usage =
	'metrics <organisation> [--day YYYY-MM-DD] [--window <days>] [--provider <name>]… [--group <name>]…';

/**
 * `metrics <organisation> [--day YYYY-MM-DD] [--window <days>] [--provider <name>]… [--group <name>]…`:
 * prints the organisation's metrics for the window that ends with the day,
 * by default yesterday in its time zone, and holds the number of days given,
 * by default 28, narrowed to the providers and the groups given, if any. It
 * prints the window and its basis; the own company's mention rate and
 * citation rate, in all, by provider and by the groups of each grouping; the
 * mention rates of all the tracked companies, from highest to lowest; how
 * many answers in the window await analysis, if any do; and whether the
 * window begins before the measurement start.
 */
export const metrics: Command = async ({ db, clock, providers, print }, args) => {
	const options = parseOptions(args);
	const organisation = await findOrganisation(db, options.slug);
	const unknown = options.providers.find((p) => !(p in providers));
	if (unknown !== undefined) {
		const known = Object.keys(providers).join(', ');
		throw new CommandError(`There is no provider "${unknown}". The providers are: ${known}.`);
	}
	const day = options.day ?? dayBefore(dayIn(organisation.timeZone, new Date(clock.now())));

	const worked = await workOutMetrics(db, {
		organisationId: organisation.id,
		day,
		windowLength: options.windowLength,
		providers: options.providers,
		groups: options.groups
	}).catch((error: unknown) => {
		throw error instanceof UnknownGroupError ? new CommandError(error.message) : error;
	});

	print(`Organisation: ${organisation.name} (${organisation.slug})`);
	print(`Day: ${day}`);
	print(`Window: ${worked.window.first} to ${worked.window.last}`);
	print(`Basis: ${count(worked.total.basis, 'answer')}`);
	print(`Providers: ${options.providers.length === 0 ? 'all' : list(options.providers)}`);
	print(`Groups: ${options.groups.length === 0 ? 'all' : list(options.groups)}`);

	// The own company's metrics, each in all, and then by each breakdown of the
	// answers, so that a metric or a breakdown added to its list is printed in
	// every place it belongs.
	const own = worked.total.mentionRates.find((c) => c.own);
	if (own) {
		const ownMetrics: [string, (values: Values) => Value][] = [
			[`Mention rate of ${own.name}`, (values) => mentionRateIn(values, own.trackedCompanyId)],
			[`Citation rate of ${own.name}`, (values) => values.citationRate]
		];
		const breakdowns: [string, [string, Values][]][] = [
			['provider', worked.byProvider.map((p) => [p.provider, p])],
			...worked.byGroup.map(({ grouping, groups }): [string, [string, Values][]] => [
				grouping,
				groups.map((g) => [g.group ?? 'no group', g])
			])
		];
		for (const [metric, valueIn] of ownMetrics) {
			print(`${metric}: ${describe(valueIn(worked.total))}`);
		}
		for (const [by, rows] of breakdowns) {
			for (const [metric, valueIn] of ownMetrics) {
				if (rows.length === 0) {
					print(`${metric} by ${by}: –`);
					continue;
				}
				print(`${metric} by ${by}:`);
				for (const [row, values] of rows) print(`  ${row}: ${describe(valueIn(values))}`);
			}
		}
	}

	print('Mention rates of the tracked companies, from highest to lowest:');
	for (const c of [...worked.total.mentionRates].sort(highestFirst)) {
		print(`  ${c.name}: ${describe(c)}`);
	}

	const awaiting = worked.awaitingAnalysis;
	if (awaiting > 0) {
		print(
			`${count(awaiting, 'answer')} in the window ${awaiting === 1 ? 'awaits' : 'await'} analysis, ` +
				`and ${awaiting === 1 ? 'counts' : 'count'} in no value yet.`
		);
	}
	if (worked.beginsBeforeMeasurementStart) {
		print(
			`The window begins before the measurement start, ${worked.measurementStart}, ` +
				'and its answers from before then count in no value.'
		);
	}
};

/** What the command is asked for: the organisation's slug, and the options, checked. */
function parseOptions(args: string[]) {
	let parsed;
	try {
		parsed = parseArgs({
			args,
			allowPositionals: true,
			strict: true,
			options: {
				day: { type: 'string' },
				window: { type: 'string' },
				provider: { type: 'string', multiple: true },
				group: { type: 'string', multiple: true }
			}
		});
	} catch {
		throw new CommandError(`Write the command as ${usage}`);
	}
	const { values, positionals } = parsed;
	if (positionals.length > 1) throw new CommandError(`Write the command as ${usage}`);
	if (values.day !== undefined && !isDay(values.day)) {
		throw new CommandError(
			`The day must be a date as YYYY-MM-DD, such as 2027-01-31, not "${values.day}".`
		);
	}
	if (values.window !== undefined && !(/^\d+$/.test(values.window) && Number(values.window) >= 1)) {
		throw new CommandError(
			`The window must be a whole number of days, at least 1, such as 28, not "${values.window}".`
		);
	}
	return {
		slug: positionals[0],
		day: values.day,
		windowLength: values.window === undefined ? undefined : Number(values.window),
		providers: [...new Set(values.provider ?? [])].sort(),
		groups: [...new Set(values.group ?? [])].sort()
	};
}

/** The mention rate of the tracked company in the values. */
function mentionRateIn(values: Values, trackedCompanyId: string): Value {
	return values.mentionRates.find((c) => c.trackedCompanyId === trackedCompanyId)!;
}

/** A value as the command prints it, such as `12.3% (10.5–14.2%) of 1,234 answers`. */
function describe(value: Value): string {
	return `${percent(value.rate)} (${percentRange(value.marginOfError)}) of ${count(value.basis, 'answer')}`;
}

/** Orders the tracked companies from the highest rate to the lowest, and those with none last, each by name. */
function highestFirst(a: CompanyValue, b: CompanyValue): number {
	return (b.rate ?? -1) - (a.rate ?? -1) || a.name.localeCompare(b.name);
}

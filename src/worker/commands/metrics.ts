import { dayBefore, dayIn, daysBefore, isDay } from '#lib/server/clock.ts';
import {
	UnknownGroupError,
	workOutMetrics,
	type Metric,
	type Value,
	type Values
} from '#lib/server/metrics.ts';
import { agreeing, count, list, percent, percentRange, signed } from '#lib/server/words.ts';
import { CommandError, findOrganisation, readOptions, type Command } from '../command.ts';

const usage =
	'metrics [--day YYYY-MM-DD] [--window <days>] [--provider <name>]… [--group <name>]… [--organisation <slug>]';

/**
 * `metrics [--day YYYY-MM-DD] [--window <days>] [--provider <name>]… [--group <name>]… [--organisation <slug>]`:
 * prints the metrics of the installation's organisation for the window that ends with the day,
 * by default yesterday in its time zone, and holds the number of days given,
 * by default 28, narrowed to the providers and the groups given, if any. It
 * prints the window and its basis; the own brand's exposure rate, mention
 * rate and citation rate, in all, by provider and by the groups of each
 * grouping; the three rates of all the tracked brands, each from highest to
 * lowest, each value with the value a year earlier and the year-on-year
 * change; the change records of the window and of the window a year earlier;
 * how many answers in the window await analysis, if any do; and whether the
 * window begins before the measurement start.
 */
export const metrics: Command = async ({ db, clock, providers, print }, args) => {
	const options = parseOptions(args);
	const organisation = await findOrganisation(db, options.organisation);
	const unknown = options.providers.find((p) => !(p in providers));
	if (unknown !== undefined) {
		const known = Object.keys(providers).join(', ');
		throw new CommandError(`There is no provider "${unknown}". The providers are: ${known}.`);
	}
	const day = options.day ?? dayBefore(dayIn(organisation.timeZone, new Date(clock.now())));
	// A window that would reach back before the year 1, which no day as
	// `YYYY-MM-DD` can name, begins then.
	const period = { first: daysBefore(day, options.windowLength - 1), last: day };

	const workedOut = await workOutMetrics(db, {
		organisationId: organisation.id,
		period,
		providers: options.providers,
		groups: options.groups
	}).catch((error: unknown) => {
		throw error instanceof UnknownGroupError ? new CommandError(error.message) : error;
	});

	print(`Organisation: ${organisation.name} (${organisation.slug})`);
	print(`Day: ${day}`);
	print(`Window: ${period.first} to ${period.last}`);
	print(`Basis: ${count(workedOut.total.basis, 'answer')}`);
	print(`Providers: ${options.providers.length === 0 ? 'all' : list(options.providers)}`);
	print(`Groups: ${options.groups.length === 0 ? 'all' : list(options.groups)}`);

	// The own brand's metrics, each in all, and then by each breakdown of the
	// answers, so that a metric or a breakdown added to its list is printed in
	// every place it belongs.
	const own = workedOut.brands.find((c) => c.own);
	if (own) {
		const ownMetrics = metricNames.map(([metric, name]): [string, (values: Values) => Value] => [
			`${name} of ${own.name}`,
			(values) => values[metric]
		]);
		const breakdowns: [string, [string, Values][]][] = [
			['provider', workedOut.byProvider.map((p) => [p.provider, p])],
			...workedOut.byGroup.map(({ grouping, groups }): [string, [string, Values][]] => [
				grouping,
				groups.map((g) => [g.group ?? 'no group', g])
			])
		];
		for (const [metric, valueIn] of ownMetrics) {
			print(`${metric}: ${describe(valueIn(workedOut.total))}`);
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

	// Each metric's values ranked, those equal in the order of the settings with the own brand first.
	for (const [metric, name] of metricNames) {
		print(`${name}s of the tracked brands, from highest to lowest:`);
		const ranked = [...workedOut.brands].sort(
			(a, b) => (b[metric].rate ?? -1) - (a[metric].rate ?? -1)
		);
		for (const c of ranked) print(`  ${c.name}: ${describe(c[metric])}`);
	}

	const { windowAYearEarlier, changeRecords } = workedOut;
	const records =
		`Change records from ${windowAYearEarlier.first} to ${windowAYearEarlier.last} ` +
		`and from ${period.first} to ${period.last}`;
	print(changeRecords.length === 0 ? `${records}: none` : `${records}:`);
	for (const r of changeRecords) print(`  ${r.day} ${r.kind}: ${r.description}`);

	const awaiting = workedOut.awaitingAnalysis;
	if (awaiting > 0) {
		print(
			`${count(awaiting, 'answer')} in the window ${agreeing(awaiting, 'await')} analysis, ` +
				`and ${agreeing(awaiting, 'count')} in no value yet.`
		);
	}
	if (workedOut.beginsBeforeMeasurementStart) {
		print(
			`The window begins before the measurement start, ${workedOut.measurementStart}, ` +
				'and its answers from before then count in no value.'
		);
	}
};

/** What the command is asked for: the options, checked. */
function parseOptions(args: string[]) {
	const values = readOptions(args, usage, {
		day: { type: 'string' },
		window: { type: 'string' },
		provider: { type: 'string', multiple: true },
		group: { type: 'string', multiple: true }
	});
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
		organisation: values.organisation,
		day: values.day,
		windowLength: values.window === undefined ? 28 : Number(values.window),
		providers: [...new Set(values.provider ?? [])].sort(),
		groups: [...new Set(values.group ?? [])].sort()
	};
}

/** Each metric with its name, in the order they are printed. */
const metricNames: [Metric, string][] = [
	['exposure', 'Exposure rate'],
	['mention', 'Mention rate'],
	['citation', 'Citation rate']
];

/**
 * A value as the command prints it, with the value a year earlier and the
 * year-on-year change, such as `12.3% (10.6–14.3%) of 1,234 answers; a year
 * earlier 10.1% of 1,180 answers; change +2.2 points (-0.3 to +4.8)`.
 */
function describe(value: Value): string {
	const { yearEarlier, yearOnYearChange: change } = value;
	return (
		`${percent(value.rate)} (${percentRange(value.marginOfError)}) of ${count(value.basis, 'answer')}; ` +
		`a year earlier ${percent(yearEarlier.rate)} of ${count(yearEarlier.basis, 'answer')}; ` +
		`change ${
			change === null
				? '–'
				: `${signed(change.points)} points ` +
					`(${signed(change.marginOfError.low)} to ${signed(change.marginOfError.high)})`
		}`
	);
}

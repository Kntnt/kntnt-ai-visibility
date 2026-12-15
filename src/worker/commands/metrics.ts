import { changeForCommands } from '#lib/change-records.ts';
import { dayBefore, daysBefore, isDay, type Days } from '#lib/days.ts';
import { dayIn } from '#lib/server/clock.ts';
import {
	UnknownGroupError,
	workOutMetrics,
	type ChangeRecord,
	type Comparison,
	type ComparisonKind,
	type Metric,
	type Metrics,
	type Value,
	type Values
} from '#lib/server/metrics.ts';
import { agreeing, count, list, percent, percentRange, signed } from '#lib/server/words.ts';
import { CommandError, findOrganisation, readOptions, type Command } from '../command.ts';

/** How many days the period holds unless `--window` gives another number. */
const defaultWindowLength = 28;

const usage =
	'metrics [--day YYYY-MM-DD] [--window <days>] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--organisation <slug>]';

/**
 * `metrics [--day YYYY-MM-DD] [--window <days>] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--organisation <slug>]`:
 * prints the metrics of the installation's organisation for the period, the
 * window that ends with the day, by default yesterday in its time zone, and
 * holds the number of days given, by default 28, narrowed to the providers
 * and the groups given, if any, and compared with a year earlier, the previous
 * period or nothing, by default as the fallback chooses. It prints the period,
 * the comparison, saying why where the fallback chose it, and the basis; the
 * own brand's exposure rate, mention rate and citation rate, in all, by
 * provider and by the groups of each grouping; the three rates of all the
 * tracked brands, each from highest to lowest, each value with the
 * comparison's value and the change; the change records of the period and of
 * the comparison; how many answers in the period await analysis, if any do;
 * and whether the period begins before the measurement start.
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
		comparison: options.comparison,
		providers: options.providers,
		groups: options.groups
	}).catch((error: unknown) => {
		throw error instanceof UnknownGroupError ? new CommandError(error.message) : error;
	});

	print(`Organisation: ${organisation.name} (${organisation.slug})`);
	print(`Day: ${day}`);
	print(`Period: ${period.first} to ${period.last}`);
	print(`Comparison: ${describeComparison(workedOut)}`);
	print(`Basis: ${count(workedOut.total.basis, 'answer')}`);
	print(`Providers: ${options.providers.length === 0 ? 'all' : list(options.providers)}`);
	print(`Groups: ${options.groups.length === 0 ? 'all' : list(options.groups)}`);

	const describe = (value: Value) => describeValue(value, workedOut.comparison);

	// The own brand's metrics, each in all, and then by each breakdown of the
	// answers, so that a metric or a breakdown added to its list is printed in
	// every place it belongs.
	const own = workedOut.brands.find((brand) => brand.own);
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
		for (const brand of ranked) print(`  ${brand.name}: ${describe(brand[metric])}`);
	}

	// The change records of each window, the comparison's first, since it begins earlier.
	const { comparison, changeRecords } = workedOut;
	const windows: [string, Days, (record: ChangeRecord) => boolean][] = [
		['period', period, (r) => r.inPeriod]
	];
	if (comparison.window !== null) {
		windows.unshift(['comparison', comparison.window, (r) => r.inComparison]);
	}
	for (const [name, { first, last }, isIn] of windows) {
		const records = changeRecords.filter(isIn);
		const heading = `Change records in the ${name}, ${first} to ${last}`;
		print(records.length === 0 ? `${heading}: none` : `${heading}:`);
		for (const r of records) print(`  ${r.day} ${r.kind}: ${changeForCommands(r)}`);
	}

	const awaiting = workedOut.awaitingAnalysis;
	if (awaiting > 0) {
		print(
			`${count(awaiting, 'answer')} in the period ${agreeing(awaiting, 'await')} analysis, ` +
				`and ${agreeing(awaiting, 'count')} in no value yet.`
		);
	}
	if (workedOut.beginsBeforeMeasurementStart) {
		print(
			`The period begins before the measurement start, ${workedOut.measurementStart}, ` +
				'and its answers from before then count in no value.'
		);
	}
};

/** What the command is asked for: the options, checked. */
function parseOptions(args: string[]) {
	const values = readOptions(args, usage, {
		day: { type: 'string' },
		window: { type: 'string' },
		compare: { type: 'string' },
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
	const { compare } = values;
	if (compare !== undefined && !isComparison(compare)) {
		throw new CommandError(`The comparison must be year, previous or none, not "${compare}".`);
	}
	return {
		organisation: values.organisation,
		day: values.day,
		windowLength: values.window === undefined ? defaultWindowLength : Number(values.window),
		comparison: compare,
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

/** Whether the text is a comparison that `--compare` takes. */
export function isComparison(text: string): text is ComparisonKind | 'none' {
	return ['year', 'previous', 'none'].includes(text);
}

/**
 * The comparison as the heading gives it, with its days, saying where the
 * fallback chose it and why, such as `the previous period, 2026-12-09 to
 * 2027-01-05, by default, since there are no answers a year earlier`.
 */
function describeComparison({ comparison }: Metrics): string {
	const what =
		comparison.window === null
			? 'none'
			: `${comparisonNames[comparison.kind]}, ${comparison.window.first} to ${comparison.window.last}`;
	if (!comparison.chosenByFallback) return what;
	const why = {
		year: '',
		previous: ', since there are no answers a year earlier',
		none: ', since there are no answers a year earlier or in the previous period'
	}[comparison.kind];
	return `${what}, by default${why}`;
}

/** Each kind of comparison as the heading names it. */
const comparisonNames: Record<ComparisonKind, string> = {
	year: 'a year earlier',
	previous: 'the previous period'
};

/**
 * A value as the command prints it, with the comparison's value and the
 * change, if there is a comparison, such as `12.3% (10.6–14.3%) of 1,234
 * answers; a year earlier 10.1% of 1,180 answers; change +2.2 points (-0.3 to
 * +4.8)`, or with the previous period, `…; in the previous period 10.1% of
 * 1,180 answers; …`.
 */
function describeValue(value: Value, { kind }: Comparison): string {
	const { comparison, change } = value;
	const described = `${percent(value.rate)} (${percentRange(value.marginOfError)}) of ${count(value.basis, 'answer')}`;
	if (kind === 'none' || comparison === null) return described;
	return (
		`${described}; ` +
		`${kind === 'year' ? 'a year earlier' : 'in the previous period'} ` +
		`${percent(comparison.rate)} of ${count(comparison.basis, 'answer')}; ` +
		`change ${
			change === null
				? '–'
				: `${signed(change.points)} points ` +
					`(${signed(change.marginOfError.low)} to ${signed(change.marginOfError.high)})`
		}`
	);
}

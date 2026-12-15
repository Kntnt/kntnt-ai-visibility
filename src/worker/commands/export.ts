import { dayBefore, isDay } from '#lib/days.ts';
import { exportFiles, exportFormats, type ExportFormat } from '#lib/exports.ts';
import { defaultPreset, presetPeriod } from '#lib/overview/address.ts';
import { dayIn } from '#lib/server/clock.ts';
import { exportFile } from '#lib/server/exports.ts';
import { filterOptionsOf } from '#lib/server/filter-options.ts';
import { firstDayWithAnswers, UnknownGroupError } from '#lib/server/metrics.ts';
import { writers } from '#lib/server/writers/formats.ts';
import { RefusedTable } from '#lib/server/writers/table.ts';
import { CommandError, findOrganisation, readOptions, type Command } from '../command.ts';
import { isComparison } from './metrics.ts';

const usage =
	'export <answers|figures|daily-counts> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--question <id>] [--format csv|xlsx|json] [--organisation <slug>]';

/**
 * `export <answers|figures|daily-counts> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--question <id>] [--format csv|xlsx|json] [--organisation <slug>]`:
 * writes a file of the exports of the installation's organisation to
 * standard output, so that a script on the server can fetch it: the same
 * file, through the same module and writer, as a download from the Overview
 * for the same period, comparison and filters, in CSV unless the format is
 * given, and with headings in English, in Excel too. The period is the
 * Overview's default, the last 90 days up to yesterday, from the first day
 * with answers where that is later, and `--from` and `--to` replace its
 * ends with the days they give, as they are, but the period ends yesterday
 * at the latest, so that no file holds a day still being collected. It
 * refuses to write Excel to a terminal, a provider, group or question that
 * the organisation doesn't have, a question and groups together, which the
 * Overview never filters by at once, a period that ends today or later,
 * and a file that its format can't hold, each with a message that says why.
 */
export const exportCommand: Command = async (
	{ db, clock, providers: known, write, toTerminal },
	args
) => {
	const options = parseOptions(args);
	if (options.format === 'xlsx' && toTerminal) {
		const { file } = options;
		throw new CommandError(
			'An Excel file is not written to a terminal. ' +
				`Send it to a file instead, as in export ${file} --format xlsx > ${file}.xlsx.`
		);
	}
	const organisation = await findOrganisation(db, options.organisation);
	const unknown = options.providers.find((p) => !Object.hasOwn(known, p));
	if (unknown !== undefined) {
		throw new CommandError(
			`There is no provider "${unknown}". The providers are: ${Object.keys(known).join(', ')}.`
		);
	}
	const now = new Date(clock.now());
	const today = dayIn(organisation.timeZone, now);
	const yesterday = dayBefore(today);
	if (options.to !== undefined && options.to > yesterday) {
		throw new CommandError(
			`The period ends yesterday, ${yesterday}, at the latest, ` +
				`so that no file holds a day still being collected, not on ${options.to}.`
		);
	}
	const byDefault = presetPeriod(defaultPreset, {
		today,
		firstDayWithAnswers: await firstDayWithAnswers(db, organisation.id)
	});
	// Unlike the Overview's, the days given are not moved inside those with
	// answers, so that a script gets the days it asks for, and nothing for
	// those without answers.
	const period = { first: options.from ?? byDefault.first, last: options.to ?? byDefault.last };
	if (period.last < period.first) {
		throw new CommandError(
			`The period would end on ${period.last}, before it begins on ${period.first}.`
		);
	}
	const filterOptions = await filterOptionsOf(db, organisation.id);
	const { question } = options;
	if (question !== undefined && !filterOptions.questions.some((q) => q.id === question)) {
		throw new CommandError(
			`There is no question with the id "${question}". ` +
				'The files give each question’s id, in their column question id.'
		);
	}
	// The providers in the order of the settings, as the Overview gives them,
	// so that what the file says it holds is the same, and after them any
	// that the settings lack, which have no answers.
	const inSettings = filterOptions.providers.map(({ provider }) => provider);
	const providers = [
		...inSettings.filter((p) => options.providers.includes(p)),
		...options.providers.filter((p) => !inSettings.includes(p)).sort()
	];
	const table = await exportFile(db, {
		organisationId: organisation.id,
		period,
		comparison: options.comparison,
		providers,
		groups: options.groups,
		question,
		file: options.file,
		madeAt: now
	}).catch((error: unknown) => {
		throw error instanceof UnknownGroupError ? new CommandError(error.message) : error;
	});
	const written = await writers[options.format].write(table, 'en').catch((error: unknown) => {
		throw error instanceof RefusedTable ? new CommandError(error.message) : error;
	});
	await write(written);
};

/** What the command is asked for: the file and the options, checked. */
function parseOptions(args: string[]) {
	const [named, ...rest] = args;
	if (named === undefined || named.startsWith('-')) {
		throw new CommandError(`Write the command as ${usage}`);
	}
	const file = exportFiles.find((f) => f === named);
	if (file === undefined) {
		throw new CommandError(
			`There is no file "${named}". The files are: ${exportFiles.join(', ')}.`
		);
	}
	const values = readOptions(rest, usage, {
		from: { type: 'string' },
		to: { type: 'string' },
		compare: { type: 'string' },
		provider: { type: 'string', multiple: true },
		group: { type: 'string', multiple: true },
		question: { type: 'string' },
		format: { type: 'string' }
	});
	const ends = [
		['first', '--from', values.from, '2027-01-01'],
		['last', '--to', values.to, '2027-01-31']
	] as const;
	for (const [end, option, day, example] of ends) {
		if (day !== undefined && !isDay(day)) {
			throw new CommandError(
				`The period’s ${end} day, ${option}, must be a date as YYYY-MM-DD, such as ${example}, not "${day}".`
			);
		}
	}
	const { compare } = values;
	if (compare !== undefined && !isComparison(compare)) {
		throw new CommandError(`The comparison must be year, previous or none, not "${compare}".`);
	}
	if (values.question !== undefined && values.group !== undefined) {
		throw new CommandError(
			'Give either --question or --group, not both: ' +
				'as on the Overview, a question is chosen in place of groups.'
		);
	}
	const format = values.format ?? 'csv';
	if (!isFormat(format)) {
		throw new CommandError(`The format must be csv, xlsx or json, not "${format}".`);
	}
	return {
		file,
		organisation: values.organisation,
		from: values.from,
		to: values.to,
		comparison: compare,
		providers: [...new Set(values.provider ?? [])],
		groups: [...new Set(values.group ?? [])],
		question: values.question,
		format
	};
}

/** Whether the text is a format of the exports. */
function isFormat(text: string): text is ExportFormat {
	return exportFormats.some((f) => f === text);
}

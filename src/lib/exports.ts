// The files of the exports, which a user downloads from the Overview, in
// their formats, by the names that their addresses and file names give them.
import type { Days } from '#lib/days.ts';
import { overviewQuery, type OverviewChoice } from '#lib/overview/address.ts';
import { defaultTab } from '#lib/overview/breakdown.ts';
import { m } from '#lib/paraglide/messages.js';

/** The files: the answers, the figures and the daily counts. */
export const exportFiles = ['answers', 'figures', 'daily-counts'] as const;

/** A file of the exports. */
export type ExportFile = (typeof exportFiles)[number];

/** Whether the text names a file of the exports. */
export function isExportFile(text: string | null | undefined): text is ExportFile {
	return exportFiles.some((file) => file === text);
}

/** The name of each file as a person reads it, in the page's language or the one given, as the Download menu and an Excel sheet give it. */
export const exportFileNames: Record<ExportFile, typeof m.download_answers> = {
	answers: m.download_answers,
	figures: m.download_figures,
	'daily-counts': m.download_daily_counts
};

/** The formats a file comes in, each by its file name's extension: CSV, Excel and JSON. */
export const exportFormats = ['csv', 'xlsx', 'json'] as const;

/** A format of the exports. */
export type ExportFormat = (typeof exportFormats)[number];

/** Whether the text names a format of the exports. */
export function isExportFormat(text: string | null | undefined): text is ExportFormat {
	return exportFormats.some((format) => format === text);
}

/**
 * The name of a file of an organisation's, by its slug, for the period, such
 * as `example-daily-counts-2026-09-01-to-2026-11-30.csv`.
 */
export function exportName(
	slug: string,
	file: ExportFile,
	{ first, last }: Days,
	format: ExportFormat
): string {
	return `${slug}-${file}-${first}-to-${last}.${format}`;
}

/**
 * The query string of a download of the file in the format, as `?…`, for the
 * period, comparison and filters that the Overview shows: its keys that
 * choose them, the period by its days, so that the file holds the days shown
 * whenever it is downloaded, and none of the keys that only choose how the
 * page shows them.
 */
export function downloadQuery(
	choice: OverviewChoice,
	file: ExportFile,
	format: ExportFormat
): `?${string}` {
	const filters = overviewQuery({
		...choice,
		preset: null,
		show: [],
		metric: 'exposure',
		tab: defaultTab,
		grouping: undefined
	});
	return `?file=${file}&format=${format}&${filters.slice(1)}`;
}

/** The file and the format that a download's query string names, if it names a file and a format the exports have. */
export function readDownload(
	query: URLSearchParams
): { file: ExportFile; format: ExportFormat } | undefined {
	const file = query.get('file');
	const format = query.get('format');
	return isExportFile(file) && isExportFormat(format) ? { file, format } : undefined;
}

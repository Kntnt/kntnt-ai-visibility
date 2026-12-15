import type { Readable } from 'node:stream';
import type { ExportFormat } from '#lib/exports.ts';
import { writeCsv } from './csv.ts';
import type { Table } from './table.ts';

/** A format's writer, which turns any file of the exports into it, with the media type of what it writes. */
export interface Writer {
	/** The media type, with its character set where it has one. */
	contentType: string;
	/** Writes the table as a stream, reading its rows as the stream is read. */
	write(table: Table): Readable;
}

/** The writer of each format. */
export const writers: Record<ExportFormat, Writer> = {
	csv: { contentType: 'text/csv; charset=utf-8', write: writeCsv }
};

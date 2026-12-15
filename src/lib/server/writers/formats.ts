import type { Readable } from 'node:stream';
import type { ExportFormat } from '#lib/exports.ts';
import type { Language } from '#lib/language.ts';
import { writeCsv } from './csv.ts';
import { writeExcel } from './excel.ts';
import { writeJson } from './json.ts';
import type { Table } from './table.ts';

/** A format's writer, which turns any file of the exports into it, with the media type of what it writes. */
export interface Writer {
	/** The media type, with its character set where it has one. */
	contentType: string;
	/**
	 * Writes the table as a stream, for a reader of the language, in which a
	 * format for people, such as Excel, writes its words. It is ready once
	 * the file can be written: at once for a format written as its rows are
	 * read, which are read as the stream is; and once they are all read for
	 * one that is made as a whole, which may refuse a table it can't hold
	 * with a `RefusedTable`.
	 */
	write(table: Table, language: Language): Promise<Readable>;
}

/** The writer of each format. */
export const writers: Record<ExportFormat, Writer> = {
	csv: {
		contentType: 'text/csv; charset=utf-8',
		write: (table) => Promise.resolve(writeCsv(table))
	},
	xlsx: {
		contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
		write: writeExcel
	},
	json: { contentType: 'application/json', write: (table) => Promise.resolve(writeJson(table)) }
};

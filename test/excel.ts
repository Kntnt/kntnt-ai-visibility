import { strFromU8, unzipSync } from 'fflate';
import readXlsxFile, { type Sheet } from 'read-excel-file/node';

// Readers of the Excel files that the tool writes, for the tests: the sheets
// as read-excel-file, by the author of the tool's writer, reads them back,
// and the number format of each cell, which a spreadsheet shows a number by.

/**
 * The sheets of the Excel file, in their order, each with its name and its
 * rows, each a value or nothing for each cell, its text as it is, spaces
 * and all.
 */
export function readWorkbook(bytes: Buffer): Promise<Sheet[]> {
	return readXlsxFile(bytes, { trim: false });
}

/** The number formats of Excel's own that the files use, by their ids. */
const builtInFormats: Record<string, string> = {
	'0': 'General',
	'9': '0%',
	'10': '0.00%',
	'14': 'mm-dd-yy'
};

/**
 * The number format of each cell of a sheet, by its address, such as `M2`,
 * as a spreadsheet reads it from the file's styles: `General` for a cell
 * with none, such as `0.0%` for a percentage with one decimal, whose
 * decimal mark a spreadsheet writes as its language does.
 */
export function numberFormats(bytes: Buffer, sheet = 1): Map<string, string> {
	const files = unzipSync(bytes);
	const styles = strFromU8(files['xl/styles.xml']);
	const custom = new Map(
		[...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map(([, id, code]) => [
			id,
			code.replaceAll('&quot;', '"').replaceAll('&amp;', '&')
		])
	);
	const cellStyles = /<cellXfs[^>]*>(.*?)<\/cellXfs>/s.exec(styles)?.[1] ?? '';
	const formatIds = [...cellStyles.matchAll(/<xf\b([^>]*)>/g)].map(
		([, attributes]) => /numFmtId="(\d+)"/.exec(attributes)?.[1] ?? '0'
	);
	const cells = strFromU8(files[`xl/worksheets/sheet${sheet}.xml`]);
	const formats = new Map<string, string>();
	for (const [, address, style] of cells.matchAll(/<c r="([A-Z]+\d+)"(?: s="(\d+)")?/g)) {
		const id = style === undefined ? '0' : formatIds[Number(style)];
		formats.set(address, custom.get(id) ?? builtInFormats[id] ?? `built-in ${id}`);
	}
	return formats;
}

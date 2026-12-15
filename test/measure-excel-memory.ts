import { buffer } from 'node:stream/consumers';
import { GCProfiler } from 'node:v8';
import { writeExcel } from '#lib/server/writers/excel.ts';
import { RefusedTable, type Cell, type Table } from '#lib/server/writers/table.ts';
import { rowsAtTheLimit, shapes, type Measured, type Shape } from './excel-memory.ts';
import { about, title } from './tables.ts';

// Measures how much the memory grows while the Excel writer makes a file of
// a shape at its limit, in a process of its own, which `measure` in
// `excel-memory.ts` starts as on a server with 2 GB:
//
//     node --expose-gc --max-old-space-size=1024 --max-semi-space-size=16 \
//       test/measure-excel-memory.ts <shape> <ballast in bytes>
//
// It prints what it measured, as JSON.

const [name, ballastGiven] = process.argv.slice(2);
const shape = shapes[name];
if (shape === undefined) throw new Error(`There is no shape "${name}".`);
const gc = globalThis.gc;
if (gc === undefined) throw new Error('The measurement needs --expose-gc.');

/**
 * A table of the shape's first rows, in pages of a thousand, each text a
 * copy of its own, as the database gives every row's texts, also those
 * that are the same in every row, such as a question's.
 */
function tableOf({ columns, row }: Shape, rows: number): Table {
	async function* pages(): AsyncGenerator<Cell[][]> {
		for (let first = 0; first < rows; first += 1_000) {
			await Promise.resolve();
			yield Array.from({ length: Math.min(1_000, rows - first) }, (_, i) =>
				row(first + i).map((cell) =>
					typeof cell === 'string' ? Buffer.from(cell).toString() : cell
				)
			);
		}
	}
	return { about, title, columns, pages: pages() };
}

/**
 * Live objects of about the bytes, as the app holds its own: a heap that
 * holds more lets more garbage pile up before it is collected.
 */
function ballastOf(bytes: number): object[] {
	const held: object[] = [];
	const start = process.memoryUsage().heapUsed;
	while (process.memoryUsage().heapUsed - start < bytes) {
		held.push(Array.from({ length: 1_000 }, (_, i) => ({ i, name: `object ${i}` })));
	}
	return held;
}

const rows = rowsAtTheLimit(shape);
// The writer's code is loaded and compiled first, as the app's is.
await buffer(await writeExcel(tableOf(shape, 100), 'en'));
const ballast = ballastOf(Number(ballastGiven));
gc();
gc();

const before = process.memoryUsage();
const profiler = new GCProfiler();
profiler.start();
const started = performance.now();
const file = await buffer(await writeExcel(tableOf(shape, rows), 'en'));
const seconds = (performance.now() - started) / 1_000;
const after = process.memoryUsage();
// The heap at its fullest: before a collection, or at the end.
const heap = Math.max(
	after.heapUsed + after.external,
	...profiler
		.stop()
		.statistics.map(({ beforeGC: { heapStatistics: h } }) => h.usedHeapSize + h.externalMemory)
);
// The most resident memory the process has had, which Node gives in kilobytes.
const resident = process.resourceUsage().maxRSS * 1_024;

// That the file is at the limit: a row more is refused.
const refused = await writeExcel(tableOf(shape, rows + 1), 'en').then(
	() => false,
	(error: unknown) => error instanceof RefusedTable
);
if (!refused) throw new Error(`A file of ${name} with ${rows + 1} rows is not refused.`);

const measured: Measured = {
	shape: name,
	ballast: Number(ballastGiven),
	rows,
	seconds,
	file: file.length,
	heap: heap - before.heapUsed - before.external,
	resident: resident - before.rss
};
// The ballast is held until here, through the measurement.
ballast.length = 0;
console.log(JSON.stringify(measured));

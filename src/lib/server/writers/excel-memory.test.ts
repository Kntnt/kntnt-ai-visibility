import { describe, expect, it } from 'vitest';
import {
	dailyCountsADay,
	measure,
	rowsAtTheLimit,
	shapes,
	typical,
	type Measured
} from '#test/excel-memory.ts';
import { memoryForAFile } from './excel.ts';

// The measurement that sets the Excel writer's estimate of the memory that
// making a file takes, `memoryTaken` in excel.ts, and what that estimate
// lets into a file of a typical measurement, which the guide to using the
// tool gives, and which the first test keeps.
//
// The writer gives write-excel-file every row at once, and it makes the
// whole file in memory, as strings and bytes, much of which is garbage that
// the heap collects only when it must. So the measurement makes, in a
// process of its own as on a server with 2 GB, a file at the limit of each
// shape of table in `test/excel-memory.ts`, from rows of numbers or of
// short texts to rows of a text as long as a cell holds, and a typical
// measurement's answers and daily counts. It reads how much the heap grew
// at most, with the memory outside it, such as the file's bytes, and how
// much the process's resident memory grew. It makes each file with the
// process holding from nothing to 300 MB of live objects first, as the app
// holds its own, since what a heap holds changes when it collects its
// garbage, and the growth with it, by up to a fifth.
//
// `memoryTaken` is set so that every file at the limit made the heap grow
// by at most 500 MB, with a margin for that spread, a cell weighing most in
// a row of short texts that are all different. The measurement takes some minutes and up to 1 GB of memory at a time, so it
// runs only when asked, and prints what it found:
//
//     MEASURE_EXCEL_MEMORY=1 pnpm test src/lib/server/writers/excel-memory.test.ts --silent=false
//
// On 15 December 2026, with Node 26.15.0 on a Mac, the heap grew by at most
// 386 MB, for twenty texts a row with the process holding 150 MB, and the
// resident memory by at most 418 MB. In the Node of the app's image, in a
// container limited to 2 GB, holding nothing and 150 MB, the heap grew by at
// most 381 MB, and the resident memory by at most 390 MB, as in
//
//     docker run --rm --memory=2g -v "$PWD:$PWD:ro" -w "$PWD" node:26.15.0-alpine \
//       node --expose-gc test/measure-excel-memory.ts texts 157286400

const MB = 2 ** 20;

describe('what of a typical measurement fits in an Excel file, by the writer’s estimate', () => {
	it('is about 5,600 answers, 18 weeks of them, and 80 days of daily counts', () => {
		const answers = rowsAtTheLimit(shapes.answers);
		const dailyCounts = rowsAtTheLimit(shapes['daily-counts']);

		expect(Math.round(answers / 100) * 100).toBe(5_600);
		expect(Math.floor(answers / typical.answersAWeek)).toBe(18);
		expect(Math.floor(dailyCounts / dailyCountsADay)).toBe(80);
	});
});

describe.runIf(process.env.MEASURE_EXCEL_MEMORY === '1')(
	'the memory that making an Excel file at the limit takes, as on a server with 2 GB',
	() => {
		const ballasts = [0, 50, 100, 150, 200, 250, 300].map((megabytes) => megabytes * MB);
		const found: Measured[] = [];

		for (const [name, shape] of Object.entries(shapes)) {
			it(`grows the heap by at most 500 MB, for ${shape.description}`, { timeout: 300_000 }, () => {
				const measured = ballasts.map((ballast) => measure(name, ballast));
				found.push(...measured);

				for (const { heap } of measured) expect(heap).toBeLessThanOrEqual(memoryForAFile);
			});
		}

		it('is written down', () => {
			const inMB = (bytes: number) => Math.round(bytes / MB);
			console.table(
				found.map(({ shape, ballast, rows, seconds, file, heap, resident }) => ({
					shape,
					'held (MB)': inMB(ballast),
					rows,
					seconds: Math.round(seconds * 10) / 10,
					'file (MB)': Math.round((file / MB) * 10) / 10,
					'heap (MB)': inMB(heap),
					'resident (MB)': inMB(resident)
				}))
			);
			expect(found).toHaveLength(Object.keys(shapes).length * ballasts.length);
		});
	}
);

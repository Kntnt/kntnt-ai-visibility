import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { charactersInACell, memoryForAFile, memoryTaken } from '#lib/server/writers/excel.ts';
import type { Cell, Column } from '#lib/server/writers/table.ts';

// Tables for measuring the memory that the Excel writer takes while it makes
// a file at its limit, in `excel-memory.test.ts`: each of a shape, such as
// one of texts or one of numbers, and two as a typical measurement's files
// are, with as many rows as the writer's estimate lets into a file.

/** A shape of table: what it is, its columns, and its rows, each the same every time it is asked for. */
export interface Shape {
	description: string;
	columns: Column[];
	row: (place: number) => Cell[];
}

/**
 * A text of the length, from the place given, so that no two places share
 * it, as answers don't: with a curly apostrophe, even in a text of ten
 * characters, and a dash, as an answer holds them, which makes JavaScript
 * hold it with two bytes a character.
 */
function textOf(place: number, length: number): string {
	const words = `${place}’s answer – `;
	return words.repeat(Math.ceil(length / words.length)).slice(0, length);
}

/** An id, such as a question's, from a number. */
const idOf = (n: number) => `${String(n).padStart(8, '0')}-7e4f-4a7e-9d1e-2f3a4b5c6d7e`;

/** The columns of the headings, each holding what it says. */
const columnsOf = (holds: Column['holds'], ...headings: string[]): Column[] =>
	headings.map((heading) => ({ heading, holds }));

/** A typical measurement, as the product requirements give it. */
export const typical = {
	questions: 50,
	providers: ['chatgpt', 'claude', 'gemini'],
	/** The own brand and a dozen competitors. */
	trackedBrands: 13,
	groupings: ['Area', 'Place'],
	answersAWeek: 300,
	/**
	 * The characters of an answer's text, and of its source references,
	 * fifteen addresses of a hundred characters: together about the 6,400 a
	 * year's 15,600 answers have at most in their under 100 MB of text, as
	 * the specification of the downloads, #72, estimated.
	 */
	text: 4_500,
	sourceReferences: 1_500
};

/** The days of a typical measurement, for the place of a row, 1 January 2027 onwards. */
const dayOf = (n: number) => new Date(Date.UTC(2027, 0, 1 + n)).toISOString().slice(0, 10);

/** A typical measurement's questions, each about eighty characters. */
const questions = Array.from(
	{ length: typical.questions },
	(_, q) => `Which accounting firm would you recommend for a café with ${q + 2} staff, and why?`
);

/** A typical measurement's tracked brands. */
const brands = Array.from({ length: typical.trackedBrands }, (_, b) => `Tracked Brand ${b + 1}`);

/** The rows a day of a typical measurement's daily counts has: a row of each tracked brand for each answer, which is the day's one to its provider and question. */
export const dailyCountsADay = (typical.answersAWeek / 7) * typical.trackedBrands;

/** The shapes of table that the measurement makes files of, by name. */
export const shapes: Record<string, Shape> = {
	numbers: {
		description: 'twenty numbers a row',
		columns: columnsOf('number', ...Array.from({ length: 20 }, (_, i) => `n${i}`)),
		row: (place) => Array.from({ length: 20 }, (_, i) => place + i / 7)
	},
	number: {
		description: 'a number a row',
		columns: columnsOf('number', 'n'),
		row: (place) => [place + 1 / 7]
	},
	empty: {
		description: 'twenty empty cells a row',
		columns: columnsOf('number', ...Array.from({ length: 20 }, (_, i) => `n${i}`)),
		row: () => Array.from({ length: 20 }, () => null)
	},
	texts: {
		description: 'twenty texts of ten characters a row, none the same',
		columns: columnsOf('text', ...Array.from({ length: 20 }, (_, i) => `t${i}`)),
		row: (place) => Array.from({ length: 20 }, (_, i) => textOf(place * 20 + i, 10))
	},
	times: {
		description: 'ten days and ten times a row',
		columns: [
			...columnsOf('day', ...Array.from({ length: 10 }, (_, i) => `d${i}`)),
			...columnsOf('time', ...Array.from({ length: 10 }, (_, i) => `t${i}`))
		],
		row: (place) => [
			...Array.from({ length: 10 }, (_, i) => dayOf((place + i) % 3_650)),
			...Array.from({ length: 10 }, (_, i) =>
				new Date(Date.UTC(2027, 0, 1) + place * 60_000 + i * 1_000).toISOString()
			)
		]
	},
	long: {
		description: 'a text as long as a cell holds a row',
		columns: columnsOf('text', 'text'),
		row: (place) => [textOf(place, 32_767)]
	},
	answers: {
		description: 'a typical measurement’s answers',
		columns: [
			...columnsOf('text', 'answer id'),
			...columnsOf('day', 'day'),
			...columnsOf('time', 'time'),
			...columnsOf('text', 'provider', 'model asked for', 'model that answered', 'effort'),
			...columnsOf('number', 'web search'),
			...columnsOf('text', 'country', 'run started by', 'ended', 'question id', 'question'),
			...columnsOf('text', 'asked as', ...typical.groupings, 'text', 'source references'),
			...brands.flatMap((brand) => columnsOf('number', `mention: ${brand}`, `citation: ${brand}`))
		],
		row: (place) => {
			const question = place % typical.questions;
			const provider = typical.providers[place % typical.providers.length];
			const asked = Date.UTC(2027, 0, 1, 6) + place * 600_000;
			return [
				idOf(place),
				new Date(asked).toISOString().slice(0, 10),
				new Date(asked).toISOString(),
				provider,
				`${provider}-model-6`,
				`${provider}-model-6-2026-11-01`,
				'medium',
				1,
				'GB',
				'schedule',
				'stop',
				idOf(10_000_000 + question),
				questions[question],
				questions[question],
				`Area ${question % 4}`,
				`Place ${question % 5}`,
				textOf(place, typical.text),
				Array.from(
					{ length: 15 },
					(_, i) => `https://www.example${i}.com/${textOf(place, 72).replace(/\W/g, '-')}`
				).join('\n'),
				...brands.flatMap((_, b) => [(place + b) % 2, (place * b) % 3 === 0 ? 1 : 0])
			];
		}
	},
	'daily-counts': {
		description: 'a typical measurement’s daily counts',
		columns: [
			...columnsOf('day', 'day'),
			...columnsOf('text', 'provider', 'question id', 'question', ...typical.groupings),
			...columnsOf('text', 'tracked brand id', 'tracked brand'),
			...columnsOf('number', 'own', 'answers', 'mentions', 'citations', 'exposures')
		],
		row: (place) => {
			const brand = place % typical.trackedBrands;
			const answer = Math.floor(place / typical.trackedBrands);
			const question = answer % typical.questions;
			return [
				dayOf(Math.floor(place / dailyCountsADay)),
				typical.providers[answer % typical.providers.length],
				idOf(10_000_000 + question),
				questions[question],
				`Area ${question % 4}`,
				`Place ${question % 5}`,
				idOf(20_000_000 + brand),
				brands[brand],
				brand === 0 ? 1 : 0,
				1,
				place % 2,
				place % 3 === 0 ? 1 : 0,
				place % 2
			];
		}
	}
};

/**
 * What a row takes of the memory by the Excel writer's estimate: 700 bytes,
 * and for each cell 50 if it is empty, else 700 and 10 for each character
 * of its text, as `memoryTaken` gives them. The measurement checks that the
 * writer agrees, by its refusal of a row more than the file at the limit.
 */
function estimateOf(columns: Column[], row: Cell[]): number {
	return row.reduce<number>(
		(sum, cell, i) =>
			sum +
			(cell === null
				? memoryTaken.emptyCell
				: memoryTaken.cell +
					(columns[i].holds === 'text' && typeof cell === 'string'
						? Math.min(cell.length, charactersInACell) * memoryTaken.character
						: 0)),
		memoryTaken.row
	);
}

/** The rows of a file of the shape at the limit: as many as the Excel writer's estimate lets in. */
export function rowsAtTheLimit({ columns, row }: Shape): number {
	let rows = 0;
	let memory = estimateOf(columns, row(0));
	while (memory <= memoryForAFile) memory += estimateOf(columns, row(++rows));
	return rows;
}

/** What the measurement of a file of a shape found, in bytes. */
export interface Measured {
	shape: string;
	/** The memory of live objects that the process held before, as the app holds its own. */
	ballast: number;
	rows: number;
	/** The seconds that the file took to make. */
	seconds: number;
	/** The size of the file. */
	file: number;
	/** How much the heap grew at most while the file was made, with the memory outside it, such as the file's bytes. */
	heap: number;
	/** How much the process's resident memory grew at most. */
	resident: number;
}

/**
 * The Node options that give the heap of a process the 1,072 MB that Node
 * gives itself in a container limited to 2 GB, as the app's is on a server
 * with 2 GB:
 *
 *     docker run --rm --memory=2g node:26.15.0-alpine \
 *       node -p 'v8.getHeapStatistics().heap_size_limit / 2 ** 20'
 *
 * With `--expose-gc`, so that the measurement starts from a heap collected.
 */
export const asOnAServerWith2GB = [
	'--expose-gc',
	'--max-old-space-size=1024',
	'--max-semi-space-size=16'
];

/** The script that measures a file of a shape, in a process of its own. */
const script = fileURLToPath(new URL('measure-excel-memory.ts', import.meta.url));

/**
 * Measures, in a process of its own, as on a server with 2 GB, how much the
 * memory grows while the Excel writer makes a file of the shape at its
 * limit, holding first live objects of the ballast's bytes, as the app
 * holds its own.
 */
export function measure(shape: string, ballast: number): Measured {
	const result = spawnSync(process.execPath, [...asOnAServerWith2GB, script, shape, `${ballast}`], {
		encoding: 'utf8',
		maxBuffer: 2 ** 20
	});
	if (result.status !== 0) throw new Error(`The measurement failed: ${result.stderr}`);
	return JSON.parse(result.stdout) as Measured;
}

import { describe, expect, it } from 'vitest';
import type { Value } from '#lib/server/metrics.ts';
import { rowsInOrder, sortOnClick, type SortableRow } from './breakdown.ts';

// How the Breakdown card's tables sort: the rows of a table in the order
// last shown, sorted stably by the column chosen, empty values last.

/** A row with these answers with a hit of these answers, and the comparison's share and the change, if any. */
function row(
	key: string,
	hits: number,
	basis: number,
	compared: number | null = null,
	points: number | null = null
): SortableRow {
	const rate = basis === 0 ? null : hits / basis;
	const value: Value = {
		answersWithHit: hits,
		basis,
		rate,
		marginOfError: rate === null ? null : { low: rate / 2, high: Math.min(1, rate * 2) },
		comparison:
			compared === null
				? null
				: { answersWithHit: 0, basis: 10, rate: compared, marginOfError: null },
		change:
			points === null
				? null
				: {
						difference: points / 100,
						interval: { low: -0.01, high: 0.01 },
						points,
						marginOfError: { low: -1, high: 1 },
						clear: false
					}
	};
	return { key, name: key === 'none' ? null : key, value };
}

const keys = (rows: SortableRow[]) => rows.map((r) => r.key);
const byName = (a: string, b: string) => a.localeCompare(b);

describe('a click on a column', () => {
	it('sorts the name column ascending, and a number column descending, the first time', () => {
		expect(sortOnClick(undefined, 'name')).toEqual({ column: 'name', descending: false });
		expect(sortOnClick({ column: 'name', descending: false }, 'share')).toEqual({
			column: 'share',
			descending: true
		});
	});

	it('reverses the sort by the column it sorts by', () => {
		expect(sortOnClick({ column: 'share', descending: true }, 'share')).toEqual({
			column: 'share',
			descending: false
		});
		expect(sortOnClick({ column: 'name', descending: false }, 'name')).toEqual({
			column: 'name',
			descending: true
		});
	});
});

describe('the rows', () => {
	const rows = [
		row('Leeds', 1, 4, 0.5, -25),
		row('York', 2, 4, null, null),
		row('Hull', 0, 0, 0.2, null),
		row('Bath', 1, 2, 0.1, 40),
		row('none', 3, 4, 0.5, 25)
	];

	it('come in their own order before any sort', () => {
		expect(keys(rowsInOrder(rows, [], undefined, byName))).toEqual([
			'Leeds',
			'York',
			'Hull',
			'Bath',
			'none'
		]);
	});

	it('sort by a number, the highest first, with empty values last either way', () => {
		const share = { column: 'share', descending: true } as const;

		expect(keys(rowsInOrder(rows, [], share, byName))).toEqual([
			'none',
			'York',
			'Bath',
			'Leeds',
			'Hull'
		]);
		expect(keys(rowsInOrder(rows, [], { ...share, descending: false }, byName))).toEqual([
			'Leeds',
			'York',
			'Bath',
			'none',
			'Hull'
		]);
		expect(keys(rowsInOrder(rows, [], { column: 'change', descending: true }, byName))).toEqual([
			'Bath',
			'none',
			'Leeds',
			'York',
			'Hull'
		]);
	});

	it('sort the counts of a row with no answers as empty', () => {
		expect(keys(rowsInOrder(rows, [], { column: 'basis', descending: false }, byName))).toEqual([
			'Bath',
			'Leeds',
			'York',
			'none',
			'Hull'
		]);
		expect(keys(rowsInOrder(rows, [], { column: 'hits', descending: false }, byName))).toEqual([
			'Leeds',
			'Bath',
			'York',
			'none',
			'Hull'
		]);
	});

	it('sort the interval by its lower bound', () => {
		expect(keys(rowsInOrder(rows, [], { column: 'interval', descending: true }, byName))).toEqual([
			'none',
			'York',
			'Bath',
			'Leeds',
			'Hull'
		]);
	});

	it('sort by name with the language’s order, the row without a name last either way', () => {
		const name = { column: 'name', descending: false } as const;

		expect(keys(rowsInOrder(rows, [], name, byName))).toEqual([
			'Bath',
			'Hull',
			'Leeds',
			'York',
			'none'
		]);
		expect(keys(rowsInOrder(rows, [], { ...name, descending: true }, byName))).toEqual([
			'York',
			'Leeds',
			'Hull',
			'Bath',
			'none'
		]);
	});

	it('keep the order last shown among equal values, so that a sort by one column and then another holds', () => {
		const comparison = rowsInOrder(rows, [], { column: 'comparison', descending: true }, byName);
		expect(keys(comparison)).toEqual(['Leeds', 'none', 'Hull', 'Bath', 'York']);

		expect(
			keys(rowsInOrder(rows, keys(comparison), { column: 'basis', descending: true }, byName))
		).toEqual(['Leeds', 'none', 'York', 'Bath', 'Hull']);
	});

	it('place rows that were not shown after those that were, in their own order', () => {
		expect(keys(rowsInOrder(rows, ['Bath', 'York'], undefined, byName))).toEqual([
			'Bath',
			'York',
			'Leeds',
			'Hull',
			'none'
		]);
	});
});

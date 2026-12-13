// The Overview's Breakdown card: its tables of the values of the period, one
// to a tab, each of rows that read alike, and how they sort.

import type { Row, Value } from '#lib/server/metrics.ts';

/** A table of the Breakdown card, by what its rows break the values down by. */
export type BreakdownTab = 'question' | 'brand' | 'provider' | 'group';

/** The tables, in the order of their tabs. */
export const breakdownTabs: readonly BreakdownTab[] = ['question', 'brand', 'provider', 'group'];

/** The table shown unless the address chooses another. */
export const defaultTab: BreakdownTab = 'question';

/**
 * A column of the tables: the row's name; the answers with a hit; the basis;
 * the share; its 95% interval; the comparison's share; and the change.
 */
export type Column = 'name' | 'hits' | 'basis' | 'share' | 'interval' | 'comparison' | 'change';

/** The columns, in the order the tables show them. */
export const columns: readonly Column[] = [
	'name',
	'hits',
	'basis',
	'share',
	'interval',
	'comparison',
	'change'
];

/** How a table is sorted: by a column, the lowest or the highest first. */
export interface Sort {
	column: Column;
	descending: boolean;
}

/**
 * The sort after a click on a column's button: the same column reversed, or
 * another column, the name ascending and a number descending.
 */
export function sortOnClick(current: Sort | undefined, column: Column): Sort {
	return current?.column === column
		? { column, descending: !current.descending }
		: { column, descending: column !== 'name' };
}

/** A row of a table, as it sorts: by its key, its name, and its value. */
export interface SortableRow {
	/** What tells it apart from the table's other rows, and from those of other tables. */
	key: string;
	/** The name it sorts by; null for a row without one, such as that of no group, which sorts last. */
	name: string | null;
	value: Value;
}

/**
 * The rows in the order to show: first those of the order last shown, by
 * their keys, in it, and the others after them, in their own order; then,
 * if there is a sort, sorted stably by its column, so that equal values keep
 * the order last shown. Empty values sort last either way, and names by the
 * comparison given, the language's.
 */
export function rowsInOrder<Row extends SortableRow>(
	rows: Row[],
	lastShown: string[],
	sort: Sort | undefined,
	compareNames: (a: string, b: string) => number
): Row[] {
	const place = new Map(lastShown.map((key, i) => [key, i]));
	const placed = rows
		.map((row, i) => ({ row, place: place.get(row.key) ?? lastShown.length + i }))
		.sort((a, b) => a.place - b.place)
		.map(({ row }) => row);
	if (sort === undefined) return placed;
	const direction = sort.descending ? -1 : 1;
	return placed.sort((a, b) => {
		const [x, y] = [sortValue(a, sort.column), sortValue(b, sort.column)];
		if (x === null || y === null) return x === null ? (y === null ? 0 : 1) : -1;
		return direction * (typeof x === 'string' ? compareNames(x, y as string) : x - (y as number));
	});
}

/**
 * What a row sorts by in a column; null for an empty value: the counts of a
 * row with no answers in the period, and the interval by its lower bound.
 */
function sortValue({ name, value }: SortableRow, column: Column): string | number | null {
	switch (column) {
		case 'name':
			return name;
		case 'hits':
			return value.basis > 0 ? value.answersWithHit : null;
		case 'basis':
			return value.basis > 0 ? value.basis : null;
		case 'share':
			return value.rate;
		case 'interval':
			return value.marginOfError?.low ?? null;
		case 'comparison':
			return value.comparison?.rate ?? null;
		case 'change':
			return value.change?.points ?? null;
	}
}

/** A row of a table of the Breakdown card: a tracked brand's value for some answers. */
export interface BreakdownRow extends SortableRow {
	/** The tracked brand whose value it is. */
	brand: { trackedBrandId: string; name: string; own: boolean };
	/** The row of the metrics' breakdown that its answers are in; none for a brand's values for all the answers. */
	row?: Row;
	/** What the side sheet's pill says of the row; none where nothing but the period and the filters picked its answers. */
	pill?: string;
	/** Whether it is the own brand's row among other brands', marked apart. */
	marked?: boolean;
	/** Whether its name is in muted text, as that of the answers in no group is. */
	muted?: boolean;
}

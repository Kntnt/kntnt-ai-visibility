import { changeKinds, type ChangeKind } from '#lib/change-records.ts';

// Which change records Status lists, which lives in its address, so that the
// page keeps them as it updates itself: the kind they are filtered by, and
// how many are shown. A key is left out at its default, and an invalid value
// falls back to it.
//
// - `kind`: the kind of change record listed, such as `question`; left out
//   for every kind.
// - `shown`: how many are listed; left out for the first 50.

/** How many change records Status lists at first, and how many more each Show more adds. */
export const changeRecordsPerPage = 50;

/** Which change records Status lists. */
export interface ChangeRecordsChoice {
	/** The kind they are filtered by, or null for every kind. */
	kind: ChangeKind | null;
	/** How many of them are listed, newest first. */
	shown: number;
}

/** Which change records the address of Status chooses. */
export function readChangeRecordsChoice(params: URLSearchParams): ChangeRecordsChoice {
	const kind = changeKinds.find((k) => k === params.get('kind')) ?? null;
	const shown = Number(params.get('shown'));
	return {
		kind,
		shown:
			Number.isSafeInteger(shown) && shown > changeRecordsPerPage ? shown : changeRecordsPerPage
	};
}

/** The query string of Status that chooses change records, such as `?kind=question&shown=100`, or none for the default. */
export function statusQuery({ kind, shown }: ChangeRecordsChoice): '' | `?${string}` {
	const params = new URLSearchParams();
	if (kind !== null) params.set('kind', kind);
	if (shown !== changeRecordsPerPage) params.set('shown', String(shown));
	const query = params.toString();
	return query === '' ? '' : `?${query}`;
}

/** The address of Status's update, such as `/status?kind=question&/update`, which gives the change records chosen. */
export function statusUpdate(choice: ChangeRecordsChoice): string {
	const query = statusQuery(choice);
	return `/status${query === '' ? '?' : `${query}&`}/update`;
}

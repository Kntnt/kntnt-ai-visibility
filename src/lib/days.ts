// Days, as `YYYY-MM-DD`: dates in no time zone, which the server, the worker
// and the pages reckon with alike.

/**
 * Days from a first to a last, both included and as `YYYY-MM-DD`, such as a
 * period, or a window that a metric value is worked out over.
 */
export interface Days {
	first: string;
	last: string;
}

const dayLength = 24 * 60 * 60_000;

/** The start of a day in UTC, in milliseconds since the epoch. */
const timeOf = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** Whether the text is a day as `YYYY-MM-DD`, one that the calendar has, from the year 1. */
export function isDay(text: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text < '0001-01-01') return false;
	// A day the calendar lacks, such as 30 February, is either refused or moved on.
	const time = timeOf(text);
	return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

/** The day before a day, both as `YYYY-MM-DD`. */
export function dayBefore(day: string): string {
	return daysBefore(day, 1);
}

/**
 * The day that many days before a day, both as `YYYY-MM-DD`; at the earliest
 * the first day of the year 1, the first that a day as `YYYY-MM-DD` can name.
 */
export function daysBefore(day: string, days: number): string {
	const time = Math.max(timeOf(day) - days * dayLength, timeOf('0001-01-01'));
	return new Date(time).toISOString().slice(0, 10);
}

/** The day after a day, both as `YYYY-MM-DD`. */
export function dayAfter(day: string): string {
	return new Date(timeOf(day) + dayLength).toISOString().slice(0, 10);
}

/** How many days there are from one day to another, both included. */
export function daysFrom(first: string, last: string): number {
	return Math.round((timeOf(last) - timeOf(first)) / dayLength) + 1;
}

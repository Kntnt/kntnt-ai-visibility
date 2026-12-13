/** Tells the time. The app, the worker and the commands take it from here, so that tests can set it. */
export interface Clock {
	/** Milliseconds since the epoch, as `Date.now()`. */
	now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

/** The day, as `YYYY-MM-DD`, that an instant falls on in a time zone. */
export function dayIn(timeZone: string, instant: Date): string {
	const part = partsIn(timeZone, instant);
	return `${part.year}-${part.month}-${part.day}`;
}

/** Whether the text is a day as `YYYY-MM-DD`, one that the calendar has, from the year 1. */
export function isDay(text: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text < '0001-01-01') return false;
	// A day the calendar lacks, such as 30 February, is either refused or moved on.
	const time = Date.parse(`${text}T00:00:00Z`);
	return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

/** Whether the text names a time zone, such as `Europe/London`. */
export function isTimeZone(name: string): boolean {
	// Intl also takes offsets such as "+01:00", which are not time zones.
	if (!/^[A-Za-z][\w+-]*(\/[\w+-]+)*$/.test(name)) return false;
	try {
		new Intl.DateTimeFormat('en', { timeZone: name });
		return true;
	} catch {
		return false;
	}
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
	const time = Math.max(
		Date.parse(`${day}T00:00:00Z`) - days * 24 * 60 * 60_000,
		Date.parse('0001-01-01T00:00:00Z')
	);
	return new Date(time).toISOString().slice(0, 10);
}

/** The day and time, as `YYYY-MM-DD HH:MM`, of an instant in a time zone. */
export function timeIn(timeZone: string, instant: Date): string {
	const part = partsIn(timeZone, instant);
	return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}`;
}

/**
 * Whether the time of day, as `HH:MM` or `HH:MM:SS`, has come by the instant
 * on its day in the time zone.
 */
export function timeOfDayHasCome(timeZone: string, timeOfDay: string, instant: Date): boolean {
	return timeIn(timeZone, instant).slice(11) >= timeOfDay.slice(0, 5);
}

function partsIn(timeZone: string, instant: Date): Record<string, string> {
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23'
	}).formatToParts(instant);
	return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}

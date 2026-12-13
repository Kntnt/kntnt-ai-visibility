// Days as `YYYY-MM-DD`, which the pages reckon with too.
export { dayAfter, dayBefore, daysBefore, isDay } from '../days.ts';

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

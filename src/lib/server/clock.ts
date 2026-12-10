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

/** The day before a day, both as `YYYY-MM-DD`. */
export function dayBefore(day: string): string {
	return new Date(Date.parse(`${day}T00:00:00Z`) - 24 * 60 * 60_000).toISOString().slice(0, 10);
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

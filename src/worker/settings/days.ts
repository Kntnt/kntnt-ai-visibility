// The days of the week each question is asked on.
import type { Weekday } from '#lib/server/db/schema.ts';

/**
 * The days of the week of new questions, each asked the times a week, beside
 * questions already placed on the days given, which keep them.
 *
 * A question's days are spaced as evenly as seven days allow: every set of
 * days a question can have is the same pattern, moved along the week. The
 * questions are placed one at a time, each where the busiest day gets as few
 * questions as possible, then on the days that have the fewest. Ties go to the
 * pattern after the one placed last, so that questions placed together, from
 * an empty week, take turns around it and fill it as evenly as can be.
 */
export function placeQuestions(
	timesAWeek: number,
	placed: Weekday[][],
	count: number
): Weekday[][] {
	// Days numbered from 0 for Monday, here.
	const load = Array<number>(7).fill(0);
	for (const days of placed) for (const day of days) load[day - 1]++;
	const pattern = Array.from({ length: timesAWeek }, (_, i) => Math.floor((i * 7) / timesAWeek));

	const result: Weekday[][] = [];
	let next = 0;
	for (let q = 0; q < count; q++) {
		const candidates = Array.from({ length: 7 }, (_, i) => {
			const start = (next + i) % 7;
			const days = pattern.map((day) => (day + start) % 7);
			return {
				start,
				days,
				busiest: Math.max(...load.map((n, day) => (days.includes(day) ? n + 1 : n))),
				fill: days.reduce((sum, day) => sum + load[day], 0)
			};
		});
		const best = candidates.reduce((a, b) =>
			b.busiest < a.busiest || (b.busiest === a.busiest && b.fill < a.fill) ? b : a
		);
		for (const day of best.days) load[day]++;
		result.push(best.days.map((day) => (day + 1) as Weekday).sort((a, b) => a - b));
		next = (best.start + 1) % 7;
	}
	return result;
}

/** The day of the week of a day given as `YYYY-MM-DD`. */
export function weekdayOf(day: string): Weekday {
	const sundayFirst = new Date(`${day}T00:00:00Z`).getUTCDay();
	return (sundayFirst === 0 ? 7 : sundayFirst) as Weekday;
}

import { languages, type Language } from '#lib/language.ts';
import { getLocale } from '#lib/paraglide/runtime.js';

// Numbers and dates as the language of the interface writes them, with Intl.
// Each function takes the language, which is the interface's own, as the
// request or the page has it, unless another is given.

/** Each language's formatter of a kind, made once, since one is slow to make. */
function cached<T>(make: (tag: string) => T): (language: Language) => T {
	const made = new Map<Language, T>();
	return (language) => {
		let formatter = made.get(language);
		if (!formatter) made.set(language, (formatter = make(languages[language].tag)));
		return formatter;
	};
}

const numbers = cached((tag) => new Intl.NumberFormat(tag));

const percentages = cached(
	(tag) =>
		new Intl.NumberFormat(tag, {
			style: 'percent',
			minimumFractionDigits: 1,
			maximumFractionDigits: 1
		})
);

// A day is a date in no time zone, so it is written as the day it is in UTC.
const dates = cached(
	(tag) =>
		new Intl.DateTimeFormat(tag, {
			day: 'numeric',
			month: 'short',
			year: 'numeric',
			timeZone: 'UTC'
		})
);

/** The start of a day, such as `2026-12-12`, in UTC. */
const instantOf = (day: string) => new Date(`${day}T00:00:00Z`);

/** A number, such as "31,204" in English and "31 204" in Swedish. */
export function formatNumber(value: number, language: Language = getLocale()): string {
	return numbers(language).format(value);
}

/** A share, such as 0.123, as a percentage with one decimal: "12.3%" in English and "12,3 %" in Swedish. */
export function formatPercentage(share: number, language: Language = getLocale()): string {
	return percentages(language).format(share);
}

/** A day, such as `2026-12-12`, as "12 Dec 2026" in English and "12 dec. 2026" in Swedish. */
export function formatDate(day: string, language: Language = getLocale()): string {
	return dates(language).format(instantOf(day));
}

/**
 * The days from one to another, both included, with what they share written
 * once, such as "1 Sept – 12 Dec 2026" in English and "1 sep.–12 dec. 2026"
 * in Swedish; one day alone is written as a date.
 */
export function formatDateRange(
	first: string,
	last: string,
	language: Language = getLocale()
): string {
	return dates(language).formatRange(instantOf(first), instantOf(last));
}

/**
 * A moment, as its day and time in the time zone, such as "1 Jan 2099, 13:00"
 * in English and "1 jan. 2099 13:00" in Swedish.
 */
export function formatDateTime(
	instant: Date,
	timeZone: string,
	language: Language = getLocale()
): string {
	return new Intl.DateTimeFormat(languages[language].tag, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZone
	}).format(instant);
}

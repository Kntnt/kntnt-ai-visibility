import { languages, type Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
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

const lists = cached((tag) => new Intl.ListFormat(tag, { type: 'conjunction' }));

const alternatives = cached((tag) => new Intl.ListFormat(tag, { type: 'disjunction' }));

const percentages = cached(
	(tag) =>
		new Intl.NumberFormat(tag, {
			style: 'percent',
			minimumFractionDigits: 1,
			maximumFractionDigits: 1
		})
);

const wholePercentages = cached(
	(tag) => new Intl.NumberFormat(tag, { style: 'percent', maximumFractionDigits: 0 })
);

const tenths = cached(
	(tag) => new Intl.NumberFormat(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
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

const daysOfMonths = cached(
	(tag) => new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short', timeZone: 'UTC' })
);

const months = cached(
	(tag) => new Intl.DateTimeFormat(tag, { month: 'long', year: 'numeric', timeZone: 'UTC' })
);

const milliseconds = cached(
	(tag) =>
		new Intl.NumberFormat(tag, {
			style: 'unit',
			unit: 'millisecond',
			unitDisplay: 'short',
			maximumFractionDigits: 0
		})
);

const seconds = cached(
	(tag) =>
		new Intl.NumberFormat(tag, {
			style: 'unit',
			unit: 'second',
			unitDisplay: 'long',
			minimumFractionDigits: 1,
			maximumFractionDigits: 1
		})
);

/** The start of a day, such as `2026-12-12`, in UTC. */
const instantOf = (day: string) => new Date(`${day}T00:00:00Z`);

/** A number, such as "31,204" in English and "31 204" in Swedish. */
export function formatNumber(value: number, language: Language = getLocale()): string {
	return numbers(language).format(value);
}

/** Items as a sentence joins them: "a, b and c" in English and "a, b och c" in Swedish. */
export function formatList(items: string[], language: Language = getLocale()): string {
	return lists(language).format(items);
}

/** Items as alternatives, any of which will do: "a, b or c" in English and "a, b eller c" in Swedish. */
export function formatAlternatives(items: string[], language: Language = getLocale()): string {
	return alternatives(language).format(items);
}

/** A share, such as 0.123, as a percentage with one decimal: "12.3%" in English and "12,3 %" in Swedish. */
export function formatPercentage(share: number, language: Language = getLocale()): string {
	return percentages(language).format(share);
}

/** A share, such as 0.2, as a whole percentage, as an axis marks it: "20%" in English and "20 %" in Swedish. */
export function formatWholePercentage(share: number, language: Language = getLocale()): string {
	return wholePercentages(language).format(share);
}

/**
 * How long something took, from milliseconds: under a second in whole
 * milliseconds, such as "84 ms", and else in seconds with one decimal, such
 * as "1.5 seconds" in English and "1,5 sekunder" in Swedish.
 */
export function formatDuration(took: number, language: Language = getLocale()): string {
	return took < 999.5
		? milliseconds(language).format(Math.max(took, 1))
		: seconds(language).format(took / 1000);
}

/** A day, such as `2026-12-12`, as "12 Dec 2026" in English and "12 dec. 2026" in Swedish. */
export function formatDate(day: string, language: Language = getLocale()): string {
	return dates(language).format(instantOf(day));
}

/** A day of a month, such as `2026-12-12`, without its year: "12 Dec" in English and "12 dec." in Swedish. */
export function formatDayOfMonth(day: string, language: Language = getLocale()): string {
	return daysOfMonths(language).format(instantOf(day));
}

/** A month, such as `2026-12`, as "December 2026" in English and "december 2026" in Swedish. */
export function formatMonth(month: string, language: Language = getLocale()): string {
	return months(language).format(instantOf(`${month}-01`));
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

/** A moment, as its time of day in the time zone, such as "13:00" in English and Swedish alike. */
export function formatTime(
	instant: Date,
	timeZone: string,
	language: Language = getLocale()
): string {
	return new Intl.DateTimeFormat(languages[language].tag, {
		hour: '2-digit',
		minute: '2-digit',
		timeZone
	}).format(instant);
}

/**
 * Half the width of an interval of shares, such as a Wilson interval, in
 * percentage points with one decimal: "8.0" in English and "8,0" in Swedish,
 * which a value's "± 8.0" gives.
 */
export function formatMargin(
	{ low, high }: { low: number; high: number },
	language: Language = getLocale()
): string {
	return tenths(language).format(50 * (high - low));
}

/**
 * A number of percentage points, such as a change or an end of its interval,
 * with one decimal and its sign: "+1.2" or "−0.8", with a true minus, and
 * "0.0" with no sign where it rounds to zero.
 */
export function formatPoints(points: number, language: Language = getLocale()): string {
	const written = tenths(language).format(Math.abs(points));
	if (roundsToZero(points)) return written;
	return `${points > 0 ? '+' : '\u2212'}${written}`;
}

/**
 * A change in percentage points, as `{arrow} {sign}{points} pp`, such as
 * "▲ +1.2 pp" in English and "▼ −0,8 %-enh." in Swedish. The arrow points up
 * or down, or across where the change rounds to zero.
 */
export function formatChange(points: number, language: Language = getLocale()): string {
	const arrow = roundsToZero(points) ? '\u2192' : points > 0 ? '\u25b2' : '\u25bc';
	return `${arrow} ${formatPoints(points, language)} ${m.percentage_points({}, { locale: language })}`;
}

/** Whether a number of percentage points is written as zero with one decimal. */
function roundsToZero(points: number): boolean {
	return Math.abs(points) < 0.05;
}

const regionNames = cached((tag) => new Intl.DisplayNames(tag, { type: 'region' }));

/** The name of a country, by its two-letter code of ISO 3166-1: "United Kingdom" for GB. */
export function formatCountry(code: string, language: Language = getLocale()): string {
	return regionNames(language).of(code) ?? code;
}

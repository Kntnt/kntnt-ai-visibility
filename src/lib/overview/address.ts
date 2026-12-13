import { dayAfter, dayBefore, daysBefore, isDay } from '#lib/days.ts';

// The Overview's state, which lives in its address, so that a view can be
// bookmarked or sent: the period, the comparison and the competitors in the
// charts, under short keys. A key is left out at its default, and an invalid
// value falls back to it.
//
// - `p`: a preset, `28`, `tq`, `lq`, `ytd` or `12m`; left out for the last 90 days.
// - `from` and `to`: a custom period's first and last days, as `YYYY-MM-DD`.
// - `cmp`: `year`, `prev` or `none`; left out where the fallback decides.
// - `show`: the ids of the competitors whose curves the charts show,
//   comma-separated; left out when none are.

/**
 * A period that moves with the days: the last 28 days; the last 90 days,
 * the default; this quarter; last quarter; the year to date; or the last
 * 12 months.
 */
export type Preset = '28' | '90' | 'tq' | 'lq' | 'ytd' | '12m';

/** The presets, in the order a menu lists them. */
export const presets: readonly Preset[] = ['28', '90', 'tq', 'lq', 'ytd', '12m'];

/** The period unless the address gives another. */
export const defaultPreset: Preset = '90';

/** A comparison chosen: a year earlier, the previous period or none. */
export type ComparisonChoice = 'year' | 'previous' | 'none';

/** The comparisons by the value of `cmp` that chooses each. */
const comparisonKeys: Record<string, ComparisonChoice> = {
	year: 'year',
	prev: 'previous',
	none: 'none'
};

/** Days, by their first and last, as `YYYY-MM-DD`. */
export interface Days {
	first: string;
	last: string;
}

/** What the Overview shows, as its address chooses it. */
export interface OverviewChoice {
	/** The preset the period is, or null for a custom period. */
	preset: Preset | null;
	/** The period, within the days a period can hold. */
	period: Days;
	/** The comparison chosen, or undefined where the fallback decides. */
	comparison: ComparisonChoice | undefined;
	/** The ids of the competitors whose curves the charts show, at most `mostCompetitorsShown`; empty for none. */
	show: string[];
}

/** The most competitors whose curves the charts show at once. */
export const mostCompetitorsShown = 7;

/** What the address can choose among, from the organisation's settings. */
export interface Choosable {
	/** The competitors' ids, which `show` can hold. */
	competitors: readonly string[];
}

/** What the days a period can hold depend on. */
export interface Today {
	/** Today, in the organisation's time zone. */
	today: string;
	/** The first day that holds a counted answer, or null when none does. */
	firstDayWithAnswers: string | null;
}

/**
 * What the Overview's query string chooses, as
 * `readOverviewAddress(page.url.searchParams, …)`. The preset, the default
 * one unless `p` names another, gives the period, and `from` and `to` each
 * replace its end, making it the days chosen. Each day is moved inside the
 * days a period can hold, from the first day with a counted answer up to
 * yesterday, and a reversed range is swapped. The competitors shown are
 * those `show` gives, where it gives at most seven different competitors.
 */
export function readOverviewAddress(
	query: URLSearchParams,
	today: Today,
	choosable: Choosable = { competitors: [] }
): OverviewChoice {
	const p = query.get('p');
	const preset =
		presets.find((preset) => preset === p && preset !== defaultPreset) ?? defaultPreset;
	const from = validDay(query.get('from'));
	const to = validDay(query.get('to'));
	let period: Pick<OverviewChoice, 'preset' | 'period'>;
	if (from === undefined && to === undefined) {
		period = { preset, period: presetPeriod(preset, today) };
	} else {
		const { first, last } = presetDays(preset, today.today);
		period = chosenDays({ first: from ?? first, last: to ?? last }, today);
	}
	return {
		...period,
		comparison: comparisonKeys[query.get('cmp') ?? ''],
		show: competitorsShown(query.get('show'), choosable.competitors)
	};
}

/**
 * The competitors that `show` gives, by their ids: none unless it gives at
 * most seven, each a competitor's, none twice.
 */
function competitorsShown(value: string | null, competitors: readonly string[]): string[] {
	const ids = value?.split(',') ?? [];
	const valid =
		ids.length <= mostCompetitorsShown &&
		new Set(ids).size === ids.length &&
		ids.every((id) => competitors.includes(id));
	return valid ? ids : [];
}

/**
 * The days a period can hold: from the first day with a counted answer up to
 * yesterday, or from any day where no day before yesterday holds one.
 */
export function periodLimits({ today, firstDayWithAnswers }: Today): {
	first: string | null;
	last: string;
} {
	const yesterday = dayBefore(today);
	return {
		first:
			firstDayWithAnswers !== null && firstDayWithAnswers <= yesterday ? firstDayWithAnswers : null,
		last: yesterday
	};
}

/** The days moved inside the days a period can hold, in order. */
function movedInside({ first, last }: Days, today: Today): Days {
	const limits = periodLimits(today);
	const inside = (day: string) =>
		day > limits.last
			? limits.last
			: limits.first !== null && day < limits.first
				? limits.first
				: day;
	[first, last] = [inside(first), inside(last)].sort();
	return { first, last };
}

/** The period a preset gives: its days, moved inside the days a period can hold. */
export function presetPeriod(preset: Preset, today: Today): Days {
	return movedInside(presetDays(preset, today.today), today);
}

/**
 * The period of the days chosen: each day moved inside the days a period can
 * hold, and a reversed range swapped. It is the first preset, in the order of
 * the menu, whose period it equals, and otherwise days of one's own.
 */
export function chosenDays(days: Days, today: Today): Pick<OverviewChoice, 'preset' | 'period'> {
	const period = movedInside(days, today);
	const preset = presets.find((preset) => {
		const given = presetPeriod(preset, today);
		return given.first === period.first && given.last === period.last;
	});
	return { preset: preset ?? null, period };
}

/** A query string of the Overview's: `?…`, or empty. */
export type OverviewQuery = '' | `?${string}`;

/**
 * The query string that chooses what the Overview shows, as `?…`, or empty
 * where everything is at its default: a preset by `p`, a custom period by
 * `from` and `to`, a comparison chosen by `cmp`, and the competitors shown
 * by `show`, in their order.
 */
export function overviewQuery({ preset, period, comparison, show }: OverviewChoice): OverviewQuery {
	const query = new URLSearchParams();
	if (preset === null) {
		query.set('from', period.first);
		query.set('to', period.last);
	} else if (preset !== defaultPreset) {
		query.set('p', preset);
	}
	if (comparison !== undefined) {
		const key = Object.keys(comparisonKeys).find((k) => comparisonKeys[k] === comparison)!;
		query.set('cmp', key);
	}
	if (show.length > 0) query.set('show', show.join(','));
	const written = query.toString();
	return written === '' ? '' : `?${written}`;
}

/**
 * The days of a preset on a day, today in the organisation's time zone. A
 * period ends yesterday at the latest, the last day whose answers are all
 * in, so this quarter and the year to date hold no day on their first day,
 * and the caller moves them inside the days a period can hold.
 */
export function presetDays(preset: Preset, today: string): Days {
	const yesterday = dayBefore(today);
	const [year, month] = today.split('-').map(Number);
	const quarterStart = dayOf(year, month - ((month - 1) % 3), 1);
	switch (preset) {
		case '28':
			return { first: daysBefore(yesterday, 27), last: yesterday };
		case '90':
			return { first: daysBefore(yesterday, 89), last: yesterday };
		case 'tq':
			return { first: quarterStart, last: yesterday };
		case 'lq': {
			const last = dayBefore(quarterStart);
			const [y, m] = last.split('-').map(Number);
			return { first: dayOf(y, m - 2, 1), last };
		}
		case 'ytd':
			return { first: dayOf(year, 1, 1), last: yesterday };
		case '12m':
			return { first: dayAfter(aYearBefore(yesterday)), last: yesterday };
	}
}

/** The same day a year before, or the last day of its month where that year's month is shorter. */
function aYearBefore(day: string): string {
	const [year, month, date] = day.split('-').map(Number);
	const lastOfMonth = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
	return dayOf(year - 1, month, Math.min(date, lastOfMonth));
}

/** A day of a month, as `YYYY-MM-DD`. */
function dayOf(year: number, month: number, date: number): string {
	const pad = (n: number, length: number) => String(n).padStart(length, '0');
	return `${pad(year, 4)}-${pad(month, 2)}-${pad(date, 2)}`;
}

/** The value if it is a day as `YYYY-MM-DD`. */
function validDay(value: string | null): string | undefined {
	return value !== null && isDay(value) ? value : undefined;
}

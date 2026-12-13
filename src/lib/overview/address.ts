import { dayAfter, dayBefore, daysBefore, isDay } from '#lib/days.ts';
import type { Metric, QuestionStatus } from '#lib/server/metrics.ts';
import { breakdownTabs, defaultTab, type BreakdownTab } from './breakdown.ts';

// The Overview's state, which lives in its address, so that a view can be
// bookmarked or sent: the period, the comparison, the filters and the
// competitors in the charts, under short keys. A key is left out at its
// default, and an invalid value falls back to it.
//
// - `p`: a preset, `28`, `tq`, `lq`, `ytd` or `12m`; left out for the last 90 days.
// - `from` and `to`: a custom period's first and last days, as `YYYY-MM-DD`.
// - `cmp`: `year`, `prev` or `none`; left out where the fallback decides.
// - `prov`: providers' names, comma-separated, such as `claude,gemini`; left
//   out for all providers.
// - `q`: the id of the one question whose answers count; left out where no
//   one question is chosen.
// - `g`: groups, grouping by grouping, such as `Area:Payroll|Tax;Place:Leeds`;
//   left out where every question counts, and where `q` is given, since one
//   question and groups exclude each other. Within a name, each of the
//   characters that separate names, `,`, `:`, `|` and `;`, is written as `%`
//   and its code, as is `%` itself.
// - `show`: the ids of the competitors whose curves the charts show,
//   comma-separated; left out when none are.
// - `m`: the metric of the Breakdown card's tables, `M` or `C`; left out for
//   exposure.
// - `t`: the Breakdown card's tab, `brand`, `provider` or `group`; left out
//   for the question table.
// - `grp`: the grouping of the group table; left out for the first grouping.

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
	/** The providers whose answers count, by name, in the order of the settings; none for all. */
	providers: string[];
	/** The id of the one question whose answers count, or undefined where none is chosen; then `groups` are none. */
	question: string | undefined;
	/**
	 * The groups whose questions' answers count, grouping by grouping, both in
	 * the order of the settings; none where every question counts. A question
	 * counts where it is in one of the groups of each grouping given.
	 */
	groups: GroupsChosen[];
	/** The ids of the competitors whose curves the charts show, at most `mostCompetitorsShown`; empty for none. */
	show: string[];
	/** The metric of the Breakdown card's tables. */
	metric: Metric;
	/** The Breakdown card's tab. */
	tab: BreakdownTab;
	/** The grouping of the group table, by name, or undefined for the first grouping. */
	grouping: string | undefined;
}

/** The most competitors whose curves the charts show at once. */
export const mostCompetitorsShown = 7;

/** The metrics of the Breakdown card's tables, by the value of `m` that chooses each; exposure, the default, has none. */
const metricKeys: Record<string, Metric> = { M: 'mention', C: 'citation' };

/** The groups chosen of a grouping, by name, in the order of the settings. */
export interface GroupsChosen {
	grouping: string;
	groups: string[];
}

/**
 * What the filters can choose from: the organisation's providers, each with
 * the model it is set to now; its groupings, each with its groups and the
 * number of questions in each; and its questions, whatever their status, each
 * with the groups it is in now; all in the order of the settings.
 */
export interface FilterOptions {
	providers: { provider: string; model: string }[];
	groupings: { grouping: string; groups: { group: string; questions: number }[] }[];
	questions: QuestionOption[];
}

/** A question that the filters can choose, with its status and the groups it is in now, one per grouping, in the order of the groupings. */
export interface QuestionOption {
	id: string;
	text: string;
	status: QuestionStatus;
	groups: { grouping: string; group: string }[];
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
 * yesterday, and a reversed range is swapped. The providers and groups are
 * those of the options that `prov` and `g` name, the question the one whose
 * id `q` gives, which leaves out the groups, and the competitors shown
 * those of the competitors, by their ids, that `show` gives, where it gives
 * at most seven, none twice.
 */
export function readOverviewAddress(
	query: URLSearchParams,
	today: Today,
	options: FilterOptions,
	competitors: readonly string[] = []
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
	const question = options.questions.find((q) => q.id === query.get('q'))?.id;
	return {
		...period,
		comparison: comparisonKeys[query.get('cmp') ?? ''],
		providers: providersIn(query.get('prov'), options),
		question,
		groups: question === undefined ? groupsIn(query.get('g'), options) : [],
		show: competitorsShown(query.get('show'), competitors),
		metric: metricKeys[query.get('m') ?? ''] ?? 'exposure',
		tab: breakdownTabs.find((tab) => tab === query.get('t')) ?? defaultTab,
		grouping: groupingIn(query.get('grp'), options)
	};
}

/** The grouping that a value of `grp` names, unless it is the first, or no grouping of the settings. */
function groupingIn(value: string | null, options: FilterOptions): string | undefined {
	const index = options.groupings.findIndex((g) => g.grouping === value);
	return index > 0 ? options.groupings[index].grouping : undefined;
}

/**
 * The competitors that a value of `show` gives, by their ids, in its order:
 * none unless it gives at most seven, each a competitor's, none twice.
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
 * The providers that a value of `prov` names, in the order of the settings;
 * none, for all, where it names every one or any name is no provider's, or
 * given twice.
 */
function providersIn(value: string | null, options: FilterOptions): string[] {
	if (value === null) return [];
	const names = value.split(',').map(unescaped);
	const known = options.providers.map((p) => p.provider);
	if (!names.every((name) => known.includes(name)) || new Set(names).size < names.length) {
		return [];
	}
	return names.length === known.length ? [] : known.filter((name) => names.includes(name));
}

/**
 * The groups that a value of `g` names, grouping by grouping, both in the
 * order of the settings; none where any grouping or group is not the
 * settings', or is given twice.
 */
function groupsIn(value: string | null, options: FilterOptions): GroupsChosen[] {
	if (value === null) return [];
	const chosen = new Map<string, string[]>();
	for (const part of value.split(';')) {
		const [grouping, names, ...more] = part.split(':');
		const known = options.groupings.find((g) => g.grouping === unescaped(grouping));
		const groups = names?.split('|').map(unescaped) ?? [];
		if (
			known === undefined ||
			names === undefined ||
			more.length > 0 ||
			chosen.has(known.grouping) ||
			new Set(groups).size < groups.length ||
			!groups.every((name) => known.groups.some((g) => g.group === name))
		) {
			return [];
		}
		chosen.set(known.grouping, groups);
	}
	return options.groupings.flatMap(({ grouping, groups }) => {
		const names = chosen.get(grouping);
		return names === undefined
			? []
			: [{ grouping, groups: groups.map((g) => g.group).filter((name) => names.includes(name)) }];
	});
}

/** The characters that separate the names in a value of the address, and `%`, which escapes them. */
const separators = /[%,:;|]/g;

/** A name as a value of the address writes it, each separator in it escaped as `%` and its code. */
function escaped(name: string): string {
	return name.replace(separators, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** A name as a value of the address writes it, with each separator in it no longer escaped. */
function unescaped(name: string): string {
	return name.replace(/%(25|2C|3A|3B|7C)/gi, (_, code: string) =>
		String.fromCharCode(parseInt(code, 16))
	);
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
 * `from` and `to`, a comparison chosen by `cmp`, the providers by `prov`,
 * the one question by `q`, or else the groups by `g`, the competitors shown
 * by `show`, in their order, and the Breakdown card's metric, tab and
 * grouping by `m`, `t` and `grp`. The characters that separate names are
 * written as they are, so that the address reads as
 * `g=Area:Payroll|Tax;Place:Leeds`.
 */
export function overviewQuery({
	preset,
	period,
	comparison,
	providers,
	question,
	groups,
	show,
	metric,
	tab,
	grouping
}: OverviewChoice): OverviewQuery {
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
	if (providers.length > 0) query.set('prov', providers.map(escaped).join(','));
	if (question !== undefined) query.set('q', question);
	else if (groups.length > 0) {
		query.set(
			'g',
			groups.map((g) => `${escaped(g.grouping)}:${g.groups.map(escaped).join('|')}`).join(';')
		);
	}
	if (show.length > 0) query.set('show', show.join(','));
	const metricKey = Object.keys(metricKeys).find((k) => metricKeys[k] === metric);
	if (metricKey !== undefined) query.set('m', metricKey);
	if (tab !== defaultTab) query.set('t', tab);
	if (grouping !== undefined) query.set('grp', grouping);
	// A separator in a name is escaped once more, as `%253A`, and stays so.
	const written = query
		.toString()
		.replace(/%(2C|3A|3B|7C)/g, (_, code: string) => String.fromCharCode(parseInt(code, 16)));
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

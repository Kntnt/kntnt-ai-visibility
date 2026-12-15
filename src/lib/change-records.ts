import { formatCountry, formatDate, formatList, formatNumber } from '#lib/format.ts';
import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { ActiveOrPaused, ProviderValues } from '#lib/settings/edit-schema.ts';

// Change records as data, and the one place that puts them into words: in
// the reader's language for the interface, and in English for the commands.
//
// A record stores its kind, what changed, the item it changed and its values
// before and after, as `Changes` gives them for each kind. A new kind of
// change is a line in `Changes`, its words in `words`, its messages in both
// languages and a case in the tests, which the types ask for; and its shape
// in the JSON Schema of a delivery, docs/delivery.schema.json, which the
// deliveries' tests ask for.

// The item a change is to, by name as it was then.
type OfProvider = { item: { provider: string } };
type OfGrouping = { item: { grouping: string } };
type OfGroup = { item: { grouping: string; group: string } };
type OfTrackedBrand = { item: { trackedBrand: string } };
type OfDomain = { item: { trackedBrand: string; domain: string } };
type OfQuestion = { item: { question: string } };
type OfQuestionInGrouping = { item: { question: string; grouping: string } };

/** A question as it is added: its status and the groups it is in. */
type QuestionAdded = OfQuestion & {
	after: { status: ActiveOrPaused; groups: string[] };
};

/** A value of an item that changed, from what to what. */
type Changed<T> = { before: T; after: T };

/**
 * What each kind of change record stores, by what changed: the item it
 * changed, if any, and its values before and after, if any.
 */
export interface Changes {
	/** The schedule, and the organisation's time zone, which its time of day is in. */
	schedule: {
		set: { after: { timesAWeek: number; timeOfDay: string; timeZone: string } };
		'times-a-week': Changed<number>;
		/** As `HH:MM`. */
		'time-of-day': Changed<string>;
		'time-zone': Changed<string>;
	};
	endings: {
		set: { after: string[] };
		changed: Changed<string[]>;
	};
	/** As `YYYY-MM-DD`. */
	'measurement-start': {
		set: { after: string };
		moved: Changed<string>;
		removed: { before: string };
	};
	grouping: {
		/** With its groups. */
		added: OfGrouping & { after: string[] };
		'group-added': OfGroup;
		'group-removed': OfGroup;
		removed: OfGrouping;
		/** By the name it had before. */
		renamed: OfGrouping & Changed<string>;
		/** A group of the grouping, by the name it had before, in the grouping by its name after. */
		'group-renamed': OfGroup & Changed<string>;
	};
	'tracked-brand': {
		added: OfTrackedBrand & { after: { own: boolean; nameVariants: string[] } };
		/** Whether it is the own brand. */
		own: OfTrackedBrand & Changed<boolean>;
		'name-variant-added': OfTrackedBrand & { after: string };
		'name-variant-removed': OfTrackedBrand & { before: string };
		removed: OfTrackedBrand;
		/** By the name it had before. */
		renamed: OfTrackedBrand & Changed<string>;
		/** A competitor made the own brand, and the own brand made a competitor: the own brand's name before and after. */
		'own-swapped': Changed<string>;
	};
	/** A domain of any tracked brand, with its pattern. */
	domain: {
		added: OfDomain & { after: string };
		pattern: OfDomain & Changed<string>;
		removed: OfDomain;
	};
	provider: {
		added: OfProvider & { after: ProviderValues };
		'switched-on': OfProvider & Changed<boolean>;
		model: OfProvider & Changed<string>;
		effort: OfProvider & Changed<string>;
		'web-search': OfProvider & Changed<boolean>;
		country: OfProvider & Changed<string | null>;
		'longest-answer': OfProvider & Changed<number>;
	};
	/** The model that a provider reports answering with, which the worker notices. */
	model: {
		reported: OfProvider & Changed<string>;
	};
	question: {
		added: QuestionAdded;
		/** An archived question brought back, as the same question. */
		'brought-back': QuestionAdded;
		/** Its text, corrected, as the same question, by the text it had before. */
		corrected: OfQuestion & Changed<string>;
		paused: OfQuestion;
		resumed: OfQuestion;
		/** From one group to another of a grouping. */
		moved: OfQuestionInGrouping & { before: string; after: string };
		/** Into a group of a grouping it was in none of. */
		'put-in': OfQuestionInGrouping & { after: string };
		/** Out of a group of a grouping, into none. */
		'taken-out': OfQuestionInGrouping & { before: string };
		archived: OfQuestion;
	};
}

/** What a change record is about, such as `question`, which its pill shows. */
export type ChangeKind = keyof Changes;

/** The name of each kind, in the order that lists of the kinds give them. */
const kindNames: Record<ChangeKind, (inputs: object, options: { locale: Language }) => string> = {
	schedule: m.kind_schedule,
	endings: m.kind_endings,
	'measurement-start': m.kind_measurement_start,
	provider: m.kind_provider,
	model: m.kind_model,
	grouping: m.kind_grouping,
	'tracked-brand': m.kind_tracked_brand,
	domain: m.kind_domain,
	question: m.kind_question
};

/** Every kind of change record, in the order that lists of the kinds give them. */
export const changeKinds = Object.keys(kindNames) as ChangeKind[];

/** The name of a kind in the language, such as "Tracked brand", which its pill shows. */
export function kindName(kind: ChangeKind, language: Language = getLocale()): string {
	return kindNames[kind]({}, { locale: language });
}

/** The data of a change record of a kind, by what changed. */
type DataOf<K extends ChangeKind> = {
	[C in keyof Changes[K]]: { kind: K; change: C } & Changes[K][C];
}[keyof Changes[K]];

/** A change record's data, as it is stored from release 0.4.0. */
export type ChangeData = { [K in ChangeKind]: DataOf<K> }[ChangeKind];

/**
 * Who made a change record: a user, by id and by name as it was then, so that
 * it outlives the user; the import; or the provider, for a model it reported.
 */
export type MadeBy =
	{ by: 'user'; id: string; name: string } | { by: 'import' } | { by: 'provider' };

/** A change record from before release 0.4.0, which holds its description in English instead of its data. */
export interface DescribedChange {
	kind: ChangeKind;
	description: string;
}

/** What a change record says: its data, or, from before release 0.4.0, its description. */
export type RecordedChange = ChangeData | DescribedChange;

/**
 * A change record in words, in the language, such as `Question archived:
 * "Which firm is best?"`, with its days, numbers and countries as the
 * language writes them. A record from before release 0.4.0 is given in its
 * English description, as it was stored.
 */
export function changeInWords(record: RecordedChange, language: Language = getLocale()): string {
	return inWords(record, language, {
		day: (day) => formatDate(day, language),
		number: (value) => formatNumber(value, language),
		country: (code) => formatCountry(code, language)
	});
}

/**
 * A change record in words as the commands print it: in English, with its
 * days and countries as they are stored, such as `2027-01-01` and `GB`.
 */
export function changeForCommands(record: RecordedChange): string {
	return inWords(record, 'en', { day: (day) => day, number: String, country: (code) => code });
}

/** How the values of a change record are written. */
interface Values {
	day: (day: string) => string;
	number: (value: number) => string;
	country: (code: string) => string;
}

function inWords(record: RecordedChange, language: Language, values: Values): string {
	if ('description' in record) return record.description;
	const say = words[record.kind][record.change as never] as (
		data: ChangeData,
		language: Language,
		values: Values
	) => string;
	return say(record, language, values);
}

/** The words of each kind of change, by what changed. */
const words: {
	[K in ChangeKind]: {
		[C in keyof Changes[K]]: (data: Changes[K][C], language: Language, values: Values) => string;
	};
} = {
	schedule: {
		set: ({ after }, locale) => m.changed_schedule_set(after, { locale }),
		'times-a-week': ({ before, after }, locale, { number }) =>
			m.changed_times_a_week({ from: number(before), to: number(after) }, { locale }),
		'time-of-day': ({ before, after }, locale) =>
			m.changed_time_of_day({ from: before, to: after }, { locale }),
		'time-zone': ({ before, after }, locale) =>
			m.changed_time_zone({ from: before, to: after }, { locale })
	},
	endings: {
		set: ({ after }, locale) =>
			m.changed_endings_set({ endings: endings(after, locale) }, { locale }),
		changed: ({ before, after }, locale) =>
			m.changed_endings({ from: endings(before, locale), to: endings(after, locale) }, { locale })
	},
	'measurement-start': {
		set: ({ after }, locale, { day }) =>
			m.changed_measurement_start_set({ day: day(after) }, { locale }),
		moved: ({ before, after }, locale, { day }) =>
			m.changed_measurement_start_moved({ from: day(before), to: day(after) }, { locale }),
		removed: ({ before }, locale, { day }) =>
			m.changed_measurement_start_removed({ day: day(before) }, { locale })
	},
	grouping: {
		added: ({ item, after }, locale) =>
			m.changed_grouping_added(
				{ grouping: item.grouping, groups: formatList(after, locale) },
				{ locale }
			),
		'group-added': ({ item }, locale) => m.changed_group_added(item, { locale }),
		'group-removed': ({ item }, locale) => m.changed_group_removed(item, { locale }),
		removed: ({ item }, locale) => m.changed_grouping_removed(item, { locale }),
		renamed: ({ before, after }, locale) =>
			m.changed_grouping_renamed({ from: before, to: after }, { locale }),
		'group-renamed': ({ item, before, after }, locale) =>
			m.changed_group_renamed({ grouping: item.grouping, from: before, to: after }, { locale })
	},
	'tracked-brand': {
		added: ({ item, after }, locale) =>
			(after.own ? m.changed_own_brand_added : m.changed_tracked_brand_added)(
				{
					brand: item.trackedBrand,
					nameVariants: formatList(
						after.nameVariants.map((v) => quoted(v, locale)),
						locale
					)
				},
				{ locale }
			),
		own: ({ item, after }, locale) =>
			(after ? m.changed_now_own_brand : m.changed_no_longer_own_brand)(
				{ brand: item.trackedBrand },
				{ locale }
			),
		'name-variant-added': ({ item, after }, locale) =>
			m.changed_name_variant_added(
				{ brand: item.trackedBrand, nameVariant: quoted(after, locale) },
				{ locale }
			),
		'name-variant-removed': ({ item, before }, locale) =>
			m.changed_name_variant_removed(
				{ brand: item.trackedBrand, nameVariant: quoted(before, locale) },
				{ locale }
			),
		removed: ({ item }, locale) =>
			m.changed_tracked_brand_removed({ brand: item.trackedBrand }, { locale }),
		renamed: ({ before, after }, locale) =>
			m.changed_tracked_brand_renamed({ from: before, to: after }, { locale }),
		'own-swapped': ({ before, after }, locale) =>
			m.changed_own_brand_swapped({ from: before, to: after }, { locale })
	},
	domain: {
		added: ({ item, after }, locale) =>
			m.changed_domain_added(
				{ brand: item.trackedBrand, domain: item.domain, pattern: after },
				{ locale }
			),
		pattern: ({ item, before, after }, locale) =>
			m.changed_pattern({ domain: item.domain, from: before, to: after }, { locale }),
		removed: ({ item }, locale) =>
			m.changed_domain_removed({ brand: item.trackedBrand, domain: item.domain }, { locale })
	},
	provider: {
		added: ({ item, after: p }, locale, { country }) =>
			m.changed_provider_added(
				{
					provider: item.provider,
					settings: [
						switched(p.switchedOn, locale),
						m.changed_with_model({ model: p.model }, { locale }),
						m.changed_with_effort({ effort: p.effort }, { locale }),
						p.webSearch
							? m.changed_with_web_search({}, { locale })
							: m.changed_without_web_search({}, { locale }),
						p.country
							? m.changed_with_country({ country: country(p.country) }, { locale })
							: m.changed_with_no_country({}, { locale }),
						m.changed_with_longest_answer({ tokens: tokens(p.longestAnswer, locale) }, { locale })
					].join(', ')
				},
				{ locale }
			),
		'switched-on': ({ item, after }, locale) =>
			ofProvider(item.provider, switched(after, locale), locale),
		model: ({ item, before, after }, locale) =>
			ofProvider(item.provider, m.changed_model({ from: before, to: after }, { locale }), locale),
		effort: ({ item, before, after }, locale) =>
			ofProvider(item.provider, m.changed_effort({ from: before, to: after }, { locale }), locale),
		'web-search': ({ item, after }, locale) =>
			ofProvider(
				item.provider,
				after
					? m.changed_web_search_switched_on({}, { locale })
					: m.changed_web_search_switched_off({}, { locale }),
				locale
			),
		country: ({ item, before, after }, locale, values) => {
			const country = (code: string | null) =>
				code === null ? m.changed_no_country({}, { locale }) : values.country(code);
			return ofProvider(
				item.provider,
				m.changed_country({ from: country(before), to: country(after) }, { locale }),
				locale
			);
		},
		'longest-answer': ({ item, before, after }, locale) =>
			ofProvider(
				item.provider,
				m.changed_longest_answer(
					{ from: tokens(before, locale), to: tokens(after, locale) },
					{ locale }
				),
				locale
			)
	},
	model: {
		reported: ({ item, before, after }, locale) =>
			ofProvider(
				item.provider,
				m.changed_model_reported({ from: before, to: after }, { locale }),
				locale
			)
	},
	question: {
		added: ({ item, after }, locale) =>
			m.changed_question_added(
				{ details: questionDetails(after, locale), question: quoted(item.question, locale) },
				{ locale }
			),
		'brought-back': ({ item, after }, locale) =>
			m.changed_question_brought_back(
				{ details: questionDetails(after, locale), question: quoted(item.question, locale) },
				{ locale }
			),
		corrected: ({ before, after }, locale) =>
			m.changed_question_corrected(
				{ from: quoted(before, locale), to: quoted(after, locale) },
				{ locale }
			),
		paused: ({ item }, locale) =>
			m.changed_question_paused({ question: quoted(item.question, locale) }, { locale }),
		resumed: ({ item }, locale) =>
			m.changed_question_resumed({ question: quoted(item.question, locale) }, { locale }),
		moved: ({ item, before, after }, locale) =>
			m.changed_question_moved(
				{
					from: before,
					to: after,
					grouping: item.grouping,
					question: quoted(item.question, locale)
				},
				{ locale }
			),
		'put-in': ({ item, after }, locale) =>
			m.changed_question_put_in(
				{ group: after, grouping: item.grouping, question: quoted(item.question, locale) },
				{ locale }
			),
		'taken-out': ({ item, before }, locale) =>
			m.changed_question_taken_out(
				{ group: before, grouping: item.grouping, question: quoted(item.question, locale) },
				{ locale }
			),
		archived: ({ item }, locale) =>
			m.changed_question_archived({ question: quoted(item.question, locale) }, { locale })
	}
};

/** What is said of a question as it is added, after its words: ", paused, in Accounting". */
function questionDetails({ status, groups }: QuestionAdded['after'], locale: Language): string {
	const details = [
		...(status === 'paused' ? [m.changed_paused({}, { locale })] : []),
		...(groups.length > 0
			? [m.changed_in_groups({ groups: formatList(groups, locale) }, { locale })]
			: [])
	];
	return details.map((detail) => `, ${detail}`).join('');
}

/** The endings, each quoted, or none. */
const endings = (list: string[], locale: Language) =>
	list.length > 0
		? formatList(
				list.map((ending) => quoted(ending, locale)),
				locale
			)
		: m.changed_no_endings({}, { locale });

/** A change to a provider, after its name: "Provider claude: switched on." */
const ofProvider = (provider: string, change: string, locale: Language) =>
	m.changed_provider({ provider, change }, { locale });

/** Switched on or off. */
const switched = (on: boolean, locale: Language) =>
	on ? m.changed_switched_on({}, { locale }) : m.changed_switched_off({}, { locale });

/** A number of tokens, such as "16,000 tokens". */
const tokens = (count: number, locale: Language) => m.changed_tokens({ count }, { locale });

/** A text in quotation marks, as the language writes them. */
const quoted = (text: string, locale: Language) => m.changed_quoted({ text }, { locale });

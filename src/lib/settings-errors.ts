import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import { getLocale } from '#lib/paraglide/runtime.js';

// The rules a change to the settings can break, as data, and the one place
// that puts them into words: in the reader's language for Settings, which
// shows each at its field, and in English for the commands.

/** A rule that a field of the settings breaks. */
export type Problem =
	| { problem: 'empty' }
	| { problem: 'missing' }
	/** A new item's id, which must be a UUID that no item has. */
	| { problem: 'id' }
	| { problem: 'time-zone' }
	| { problem: 'ending'; ending: string }
	| { problem: 'ending-twice'; ending: string }
	| { problem: 'day' }
	| { problem: 'times-a-week' }
	| { problem: 'time-of-day' }
	| { problem: 'unknown-provider'; provider: string; providers: string[] }
	| { problem: 'provider-added'; provider: string }
	| { problem: 'country' }
	| { problem: 'longest-answer' }
	/** An API key entered for a provider whose key `.env` gives, in the variable. */
	| { problem: 'key-in-env'; variable: string }
	/** An API key entered with no key secret set to seal it with. */
	| { problem: 'no-key-secret' }
	/** A rule of the provider's own, in its adapter's English words. */
	| { problem: 'provider'; message: string }
	| { problem: 'name-taken'; name: string }
	| { problem: 'no-groups' }
	| { problem: 'no-name-variants' }
	| { problem: 'name-variant-twice'; nameVariant: string }
	| { problem: 'domain' }
	| { problem: 'pattern'; reason: string }
	| { problem: 'own-brand-removed' }
	| { problem: 'question-taken' }
	| { problem: 'archived-question-taken' }
	| { problem: 'group-of-another-grouping' }
	/** A correction outside the correction rule, which the administrator has not said is more than a correction. */
	| { problem: 'more-than-a-correction' };

/** A problem in words, in the language, such as `The name "Area" is taken.` */
export function problemInWords(problem: Problem, language: Language = getLocale()): string {
	const say = words[problem.problem] as (problem: Problem, locale: Language) => string;
	return say(problem, language);
}

const words: {
	[P in Problem['problem']]: (
		problem: Extract<Problem, { problem: P }>,
		locale: Language
	) => string;
} = {
	empty: (_, locale) => m.problem_empty({}, { locale }),
	missing: (_, locale) => m.problem_missing({}, { locale }),
	id: (_, locale) => m.problem_id({}, { locale }),
	'time-zone': (_, locale) => m.problem_time_zone({}, { locale }),
	ending: ({ ending }, locale) => m.problem_ending({ ending }, { locale }),
	'ending-twice': ({ ending }, locale) => m.problem_ending_twice({ ending }, { locale }),
	day: (_, locale) => m.problem_day({}, { locale }),
	'times-a-week': (_, locale) => m.problem_times_a_week({}, { locale }),
	'time-of-day': (_, locale) => m.problem_time_of_day({}, { locale }),
	'unknown-provider': ({ provider, providers }, locale) =>
		m.problem_unknown_provider({ provider, providers: providers.join(', ') }, { locale }),
	'provider-added': ({ provider }, locale) => m.problem_provider_added({ provider }, { locale }),
	country: (_, locale) => m.problem_country({}, { locale }),
	'longest-answer': (_, locale) => m.problem_longest_answer({}, { locale }),
	'key-in-env': ({ variable }, locale) => m.problem_key_in_env({ variable }, { locale }),
	'no-key-secret': (_, locale) => m.problem_no_key_secret({}, { locale }),
	provider: ({ message }) => message,
	'name-taken': ({ name }, locale) => m.problem_name_taken({ name }, { locale }),
	'no-groups': (_, locale) => m.problem_no_groups({}, { locale }),
	'no-name-variants': (_, locale) => m.problem_no_name_variants({}, { locale }),
	'name-variant-twice': ({ nameVariant }, locale) =>
		m.problem_name_variant_twice({ nameVariant }, { locale }),
	domain: (_, locale) => m.problem_domain({}, { locale }),
	pattern: ({ reason }, locale) => m.problem_pattern({ reason }, { locale }),
	'own-brand-removed': (_, locale) => m.problem_own_brand_removed({}, { locale }),
	'question-taken': (_, locale) => m.problem_question_taken({}, { locale }),
	'archived-question-taken': (_, locale) => m.problem_archived_question_taken({}, { locale }),
	'group-of-another-grouping': (_, locale) => m.problem_group_of_another_grouping({}, { locale }),
	'more-than-a-correction': (_, locale) => m.problem_more_than_a_correction({}, { locale })
};

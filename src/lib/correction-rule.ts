import distance from 'damerau-levenshtein';

// The rule that guards the choice an administrator makes when a question's
// text changes, between a correction, which keeps it the same question, and
// a new question (ADR 0004). No rule can tell a misspelling put right from a
// new word, so the rule only says how much changed: it never asks a
// dictionary or a provider. It runs in Settings, to preselect the choice and
// warn, and in the settings module, which refuses a correction outside it
// unless the administrator says they know it is more than a correction.

/**
 * How much a question's text changed: only capitals and punctuation, a few
 * letters within the rule, or more, outside it.
 */
export type CorrectionVerdict = 'case-and-punctuation' | 'within' | 'outside';

/** The most words that may differ within the rule. */
const wordsThatMayDiffer = 2;

/** The letters a word of this many letters or more may differ by within the rule, rather than one. */
const longWord = 8;

/**
 * How much the text changed, from before to after:
 *
 * - **Only case and punctuation:** the texts are equal once lower-cased and
 *   stripped of punctuation, with runs of white space as one.
 * - **Within the rule:** the same words in the same order, with at most two
 *   that differ, each by at most one letter added, removed, replaced or
 *   swapped with its neighbour (the Damerau–Levenshtein distance), or by two
 *   in a word of eight letters or more, before or after.
 * - **Outside the rule:** anything else, such as a word added or removed.
 */
export function correctionVerdict(before: string, after: string): CorrectionVerdict {
	const was = wordsOf(before);
	const is = wordsOf(after);
	if (was.join(' ') === is.join(' ')) return 'case-and-punctuation';
	if (was.length !== is.length) return 'outside';
	const differing = was.map((word, i) => [word, is[i]]).filter(([a, b]) => a !== b);
	const small = ([a, b]: string[]) => {
		const letters = Math.max([...a].length, [...b].length);
		return distance(a, b).steps <= (letters >= longWord ? 2 : 1);
	};
	return differing.length <= wordsThatMayDiffer && differing.every(small) ? 'within' : 'outside';
}

/** The words of a text, lower-cased and stripped of punctuation, with letters composed as one. */
function wordsOf(text: string): string[] {
	return text
		.normalize('NFC')
		.toLowerCase()
		.replace(/\p{P}/gu, '')
		.split(/\s+/u)
		.filter((word) => word !== '');
}

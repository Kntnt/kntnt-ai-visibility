import type { Mention, TrackedCompany } from './index.ts';
import { prepared, type PreparedText } from './prepared-text.ts';

/** A word character: a letter, a combining mark or a digit, of any alphabet. */
const wordCharacter = String.raw`[\p{L}\p{M}\p{Nd}]`;

/**
 * Finds the mentions of the tracked companies in the text, each name variant
 * on its own or with one of the endings. Each company is searched on its own,
 * and each of its name variants gives one mention, with every place it occurs
 * in the text as stored, its ending included.
 */
export function findMentions(
	text: PreparedText,
	companies: TrackedCompany[],
	endings: string[]
): Mention[] {
	const ending = endingPattern(endings);
	return companies.flatMap((company) =>
		[...new Set(company.nameVariants)].flatMap((nameVariant) => {
			const pattern = patternOf(nameVariant, ending);
			if (!pattern) return [];
			const positions = [...text.text.matchAll(pattern)].map((m) => ({
				start: text.starts[m.index],
				end: text.ends[m.index + m[0].length - 1]
			}));
			return positions.length > 0 ? [{ trackedCompanyId: company.id, nameVariant, positions }] : [];
		})
	);
}

/**
 * The regular expression that finds a name variant as a whole word, ignoring
 * case: with no word character directly before it, and after it either no
 * word character, or the ending and then no word character. Each space in it
 * matches one or more whitespace characters of any kind that Unicode lists,
 * and every other character matches itself. Undefined for a name variant of nothing but
 * invisible characters, which matches nothing.
 */
function patternOf(nameVariant: string, ending: string): RegExp | undefined {
	const name = prepared(nameVariant);
	if (name === '') return undefined;
	const pattern = name
		.split(' ')
		.map(RegExp.escape)
		.join(String.raw`\p{White_Space}+`);
	return new RegExp(`(?<!${wordCharacter})${pattern}${ending}(?!${wordCharacter})`, 'giu');
}

/** The part of a name variant's pattern that matches one of the endings, or none. */
function endingPattern(endings: string[]): string {
	const letters = [...new Set(endings.map(prepared))].filter((e) => e !== '');
	return letters.length > 0 ? `(?:${letters.map(RegExp.escape).join('|')})?` : '';
}

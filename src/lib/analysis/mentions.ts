import type { Mention, TrackedCompany } from './index.ts';
import { prepared, type PreparedText } from './prepared-text.ts';

/** A word character: a letter, a combining mark or a digit, of any alphabet. */
const wordCharacter = String.raw`[\p{L}\p{M}\p{Nd}]`;

/**
 * Finds the mentions of the tracked companies in the text. Each company is
 * searched on its own, and each of its name variants gives one mention, with
 * every place it occurs in the text as stored.
 */
export function findMentions(text: PreparedText, companies: TrackedCompany[]): Mention[] {
	return companies.flatMap((company) =>
		[...new Set(company.nameVariants)].flatMap((nameVariant) => {
			const pattern = patternOf(nameVariant);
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
 * case: with no word character directly before it, and none directly after.
 * Each space in it matches one or more whitespace characters of any kind, and
 * every other character matches itself. Undefined for a name variant of
 * nothing but invisible characters, which matches nothing.
 */
function patternOf(nameVariant: string): RegExp | undefined {
	const name = prepared(nameVariant);
	if (name === '') return undefined;
	const pattern = name
		.split(' ')
		.map(RegExp.escape)
		.join(String.raw`\s+`);
	return new RegExp(`(?<!${wordCharacter})${pattern}(?!${wordCharacter})`, 'giu');
}

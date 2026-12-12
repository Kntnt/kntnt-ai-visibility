import { wordCharacters } from './characters.ts';
import type { Mention, TrackedCompany } from './index.ts';
import { prepared, type PreparedText } from './prepared-text.ts';

/** A word character. */
const wordCharacter = `[${wordCharacters}]`;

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
			const name = namePattern(nameVariant);
			if (name === undefined) return [];
			// As a whole word: with no word character directly before it, and
			// after it either no word character, or the ending and then none.
			const pattern = new RegExp(
				`(?<!${wordCharacter})${name}${ending}(?!${wordCharacter})`,
				'giu'
			);
			const positions = [...text.text.matchAll(pattern)].map((m) => ({
				start: text.starts[m.index],
				end: text.ends[m.index + m[0].length - 1]
			}));
			return positions.length > 0 ? [{ trackedCompanyId: company.id, nameVariant, positions }] : [];
		})
	);
}

/**
 * Gives a test of whether a prepared text, all of it, is a name variant of one
 * of the tracked companies, on its own or with one of the endings, by the
 * rules that find a mention.
 */
export function nameVariantMatcher(
	companies: TrackedCompany[],
	endings: string[]
): (text: string) => boolean {
	const ending = endingPattern(endings);
	const names = companies
		.flatMap((company) => company.nameVariants)
		.map(namePattern)
		.filter((name) => name !== undefined);
	if (names.length === 0) return () => false;
	const pattern = new RegExp(`^(?:${names.join('|')})${ending}$`, 'iu');
	return (text) => pattern.test(text);
}

/**
 * The part of the regular expression that matches a name variant, ignoring
 * case: each space in it matches one or more whitespace characters of any kind
 * that Unicode lists, and every other character matches itself. Undefined for
 * a name variant of nothing but invisible characters, which matches nothing.
 */
function namePattern(nameVariant: string): string | undefined {
	const name = prepared(nameVariant);
	if (name === '') return undefined;
	return name
		.split(' ')
		.map(RegExp.escape)
		.join(String.raw`\p{White_Space}+`);
}

/** The part of a name variant's pattern that matches one of the endings, or none. */
function endingPattern(endings: string[]): string {
	const letters = [...new Set(endings.map(prepared))].filter((e) => e !== '');
	return letters.length > 0 ? `(?:${letters.map(RegExp.escape).join('|')})?` : '';
}

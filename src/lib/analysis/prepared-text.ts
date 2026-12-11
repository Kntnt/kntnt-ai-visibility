/**
 * A text as the analysis matches in it: in Unicode normal form NFC, with no
 * invisible formatting characters, and with where each of its code units came
 * from in the text as stored.
 */
export interface PreparedText {
	text: string;
	/** For each code unit of `text`, where the character it came from starts in the text as stored. */
	starts: number[];
	/** For each code unit of `text`, where the character it came from ends in the text as stored. */
	ends: number[];
}

/**
 * The invisible formatting characters, which matching ignores: the soft
 * hyphen, the zero-width joiner and non-joiner, the word joiner and their like,
 * as Unicode lists them.
 */
const invisible = /\p{Default_Ignorable_Code_Point}/gu;

const characters = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/** A name variant, or any other short text, made ready to compare: in NFC, with no invisible characters. */
export function prepared(text: string): string {
	return text.replace(invisible, '').normalize('NFC');
}

/**
 * Prepares a text for matching. Each character as the reader sees it, a
 * letter with its combining marks, is prepared on its own, so that every
 * position in the prepared text can be traced back to the text as stored.
 */
export function prepare(stored: string): PreparedText {
	let text = '';
	const starts: number[] = [];
	const ends: number[] = [];
	for (const { segment, index } of characters.segment(stored)) {
		const character = prepared(segment);
		text += character;
		for (let i = 0; i < character.length; i++) {
			starts.push(index);
			ends.push(index + segment.length);
		}
	}
	return { text, starts, ends };
}

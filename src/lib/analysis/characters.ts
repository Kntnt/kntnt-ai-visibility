// The kinds of character that the analysis tells apart, for its regular expressions.

/**
 * The word characters, for use inside a character class: the letters, the
 * combining marks and the digits, of any alphabet.
 */
export const wordCharacters = String.raw`\p{L}\p{M}\p{Nd}`;

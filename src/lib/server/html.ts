/**
 * The text, with the characters that HTML gives a meaning written as
 * references, so that HTML reads it as text, in an element or in an
 * attribute's quoted value.
 */
export function escaped(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

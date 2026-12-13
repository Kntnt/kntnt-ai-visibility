import type { Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * The style sheet that numbers the printed pages, "Page X of Y" in the
 * page's language, in the bottom right margin box, where the browser counts
 * the pages. A margin box takes no text from the page, so the words are
 * written into the style sheet, between the counters.
 */
export function pageNumbering(language?: Language): string {
	return `@page { @bottom-right { ${pageNumber(language)} } }`;
}

/** The declarations of the margin box of "Page X of Y": its words and the counters, and its look, the footer's. */
function pageNumber(language?: Language): string {
	const page = '\uE000';
	const pages = '\uE001';
	const content = m
		.page_number({ page, pages }, { locale: language })
		.split(/([\uE000\uE001])/)
		.filter((part) => part !== '')
		.map((part) =>
			part === page ? 'counter(page)' : part === pages ? 'counter(pages)' : cssString(part)
		)
		.join(' ');
	return `content: ${content}; color: #52525b; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 8pt;`;
}

/** A text as a CSS string, which can't end the string or the style element it stands in. */
function cssString(text: string): string {
	return `"${text.replace(/[\\"<\n]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;
}

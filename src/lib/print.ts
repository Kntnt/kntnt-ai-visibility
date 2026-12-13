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

/**
 * The page box of the Overview's print preview, whose pages Paged.js lays out
 * from the same style sheets as the browser prints by: the tool's own header
 * and footer, which the print frame marks, are running elements in its
 * margins, since only a browser that prints repeats the frame's table header
 * and footer groups on each page. "Page X of Y" stays in the bottom right
 * margin box, beside the footer. Paged.js takes a margin box from the last
 * rule that sets it, whole, so this one says all of it again.
 */
export function previewPageBox(language?: Language): string {
	return `
@page {
	margin: 24mm 14mm 22mm;
	@top-center { content: element(printedHeader); vertical-align: bottom; }
	@bottom-left { content: element(printedFooter); vertical-align: top; width: 140mm; }
	@bottom-right { ${pageNumber(language)} vertical-align: bottom; padding-bottom: 4mm; }
}
[data-print='header'] { position: running(printedHeader); }
[data-print='footer'] { position: running(printedFooter); }
`;
}

/**
 * Whether a browser, by its user agent, prints lines of its own, its headers
 * and footers, over a page without margins, such as the print preview's:
 * Firefox and Safari on a Mac do, and each has a switch for them in its print
 * dialog. Chrome and Edge leave them out where there is no margin, and a
 * phone's print dialog has no such switch.
 */
export function printsLinesOfItsOwn(userAgent: string): boolean {
	if (/Android|iPhone|iPad|Mobile/.test(userAgent)) return false;
	if (/Firefox\//.test(userAgent)) return true;
	return (
		/Macintosh/.test(userAgent) &&
		/Version\/[\d.]+.*Safari\//.test(userAgent) &&
		!/Chrome|Chromium|CriOS|FxiOS|EdgiOS|Edg\//.test(userAgent)
	);
}

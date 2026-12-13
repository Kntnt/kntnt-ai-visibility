import { formatDate } from '#lib/format.ts';
import { languages, type Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import { pageNumbering } from '#lib/print.ts';
import { dayIn } from '#lib/server/clock.ts';
import type { Theme } from '#lib/theme.ts';

/**
 * The error page, 500, for a request that the tool could not even begin to
 * answer, such as when it cannot read from the database who is signed in, so
 * that no page of its own, nor its style sheet, can be drawn: a page of its
 * own that says that something went wrong, in the user's language and theme,
 * with the colours of the spec's table. Like the error page, it says nothing
 * of what went wrong. It prints as every page does, within the tool's own
 * header and footer, in the light theme.
 */
export function failurePage(language: Language, theme: Theme): string {
	const options = { locale: language };
	const title = m.error_failed({}, options);
	return `<!doctype html>
<html lang="${languages[language].tag}" data-theme="${theme}">
	<head>
		<meta charset="utf-8" />
		<meta name="viewport" content="width=device-width, initial-scale=1" />
		<title>${escaped(m.page_title({ page: title }, options))}</title>
		<style>${style}${pageNumbering(language)}</style>
	</head>
	<body>
		<div class="frame">
			<div class="printed" data-print="header">
				<div>
					<p><b>${escaped(m.product({}, options))}</b></p>
					<p>${escaped(title)}</p>
				</div>
			</div>
			<main>
				<div>
					<p class="muted">${escaped(m.product({}, options))}</p>
					<h1>${escaped(title)}</h1>
					<p>${escaped(m.error_failed_text({}, options))}</p>
					<p class="muted">${escaped(m.error_code({ status: 500 }, options))}</p>
				</div>
			</main>
			<div class="printed" data-print="footer">
				<div>
					<p>${escaped(m.results_footer({}, options))}</p>
					<p>${escaped(m.printed({ date: formatDate(dayIn('UTC', new Date()), language) }, options))}</p>
				</div>
			</div>
		</div>
	</body>
</html>
`;
}

/** The text, written so that HTML reads it as text. */
function escaped(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

const dark = `
	color-scheme: dark;
	--background: #222226;
	--foreground: #f4f4f5;
	--card: #2a2a2f;
	--border: #3b3b42;
	--muted-foreground: #a1a1ab;`;

/** As the pages outside the tool's frame look, such as sign-in: a card in the middle of the window. */
const style = `
	:root {
		color-scheme: light;
		--background: #ffffff;
		--foreground: #0a0a0b;
		--card: #ffffff;
		--border: #e4e4e7;
		--muted-foreground: #71717a;
	}
	@media screen {
		[data-theme='dark'] {${dark}
		}
		@media (prefers-color-scheme: dark) {
			[data-theme='auto'] {${dark}
			}
		}
	}
	body {
		margin: 0;
		background: var(--background);
		color: var(--foreground);
		font-family: ui-sans-serif, system-ui, sans-serif;
		line-height: 1.5;
	}
	main {
		box-sizing: border-box;
		display: flex;
		min-height: 100svh;
		align-items: center;
		justify-content: center;
		padding: 1rem;
	}
	main > div {
		box-sizing: border-box;
		width: 100%;
		max-width: 28rem;
		padding: 1.5rem;
		border: 1px solid var(--border);
		border-radius: 0.875rem;
		background: var(--card);
	}
	h1 {
		margin: 0 0 1rem;
		font-size: 1.25rem;
		font-weight: 600;
	}
	p {
		margin: 0 0 1rem;
	}
	p:last-child {
		margin-bottom: 0;
	}
	.muted {
		color: var(--muted-foreground);
		font-size: 0.875rem;
	}
	.printed {
		display: none;
	}
	@page {
		size: A4 portrait;
		margin: 0 14mm 10mm;
		@bottom-right {
			color: #52525b;
			font-family: ui-sans-serif, system-ui, sans-serif;
			font-size: 8pt;
		}
	}
	@media print {
		.frame {
			display: table;
			width: 100%;
			table-layout: fixed;
		}
		.printed {
			break-inside: avoid;
			color: var(--muted-foreground);
			font-size: 0.75rem;
		}
		.printed > div {
			display: flex;
			justify-content: space-between;
			gap: 1.5rem;
		}
		.printed p {
			margin: 0;
		}
		[data-print='header'] {
			display: table-header-group;
		}
		[data-print='header'] > div {
			margin-bottom: 1.5rem;
			padding: 10mm 0 0.5rem;
			border-bottom: 1px solid var(--border);
		}
		[data-print='footer'] {
			display: table-footer-group;
		}
		[data-print='footer'] > div {
			margin-top: 1.5rem;
			padding-top: 0.5rem;
			border-top: 1px solid var(--border);
		}
		main {
			display: block;
			min-height: 0;
			padding: 0;
		}
	}`;

import { languages, type Language } from '#lib/language.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Theme } from '#lib/theme.ts';

/**
 * The error page, 500, for a request that the tool could not even begin to
 * answer, such as when it cannot read from the database who is signed in, so
 * that no page of its own, nor its style sheet, can be drawn: a page of its
 * own that says that something went wrong, in the user's language and theme,
 * with the colours of the spec's table. Like the error page, it says nothing
 * of what went wrong.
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
		<style>${style}</style>
	</head>
	<body>
		<main>
			<div>
				<p class="muted">${escaped(m.product({}, options))}</p>
				<h1>${escaped(title)}</h1>
				<p>${escaped(m.error_failed_text({}, options))}</p>
				<p class="muted">${escaped(m.error_code({ status: 500 }, options))}</p>
			</div>
		</main>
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
	[data-theme='dark'] {${dark}
	}
	@media (prefers-color-scheme: dark) {
		[data-theme='auto'] {${dark}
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
	}`;

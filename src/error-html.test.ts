import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { m } from '#lib/paraglide/messages.js';

// SvelteKit's static fallback page can't use the messages, so it holds their
// texts itself, in both languages.

const page = readFileSync(new URL('error.html', import.meta.url), 'utf8')
	.replaceAll(/\s+/g, ' ')
	.replaceAll('> ', '>')
	.replaceAll(' <', '<');

test.for(['en', 'sv'] as const)(
	'the fallback page holds the texts of the error page in %s',
	(language) => {
		const options = { locale: language };
		expect(page).toContain(`<h1>${m.error_failed({}, options)}</h1>`);
		expect(page).toContain(`<p>${m.error_failed_text({}, options)}</p>`);
		expect(page).toContain(m.error_code({ status: '%sveltekit.status%' }, options));
	}
);

test('the fallback page shows the message, which holds the reference of an unexpected error', () => {
	expect(page).toContain('%sveltekit.error.message%');
});

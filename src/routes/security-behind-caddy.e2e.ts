import { expectSecurityHeaders, responsesOfEachKind } from '#test/browser/security.ts';
import { expect, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { signInTheAdministrator } from '#test/browser/users.ts';

// The example organisation, set up with one administrator, reached through
// Caddy, with HTTPS, as in an installation.
test.use({ template: 'security-behind-caddy', behindCaddy: true, ignoreHTTPSErrors: true });

test('behind Caddy, every kind of response carries the policy and the other security headers, with HTTPS alone for a year', async ({
	page,
	app
}) => {
	const responses = await responsesOfEachKind(page, app);

	expect(Object.keys(responses)).toHaveLength(13);
	expect(responses['a static file'].status()).toBe(200);
	expect(responses['the refusal of a form sent from another site'].status()).toBe(403);
	expect(responses['SvelteKit’s response where the hooks fail for a page’s data'].status()).toBe(
		500
	);
	for (const [kind, response] of Object.entries(responses)) {
		expectSecurityHeaders(kind, response, true);
	}
});

test('behind Caddy, the theme and language cookies are sent to the tool alone, and over HTTPS alone', async ({
	page,
	context
}) => {
	// Once the page has hydrated, which it has when the browser has loaded all it needs.
	await page.goto('/sign-in', { waitUntil: 'networkidle' });
	await page.getByRole('button', { name: 'Theme: Auto' }).click();
	await page.getByRole('menuitemradio', { name: 'Dark' }).click();
	await signInTheAdministrator(page);
	await page.getByRole('button', { name: administrator.name }).click();
	await page.getByRole('menu').getByRole('menuitemradio', { name: 'Svenska' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Översikt');

	const cookies = await context.cookies();
	expect(cookies.find(({ name }) => name === 'kav-theme')).toMatchObject({
		value: 'dark',
		sameSite: 'Lax',
		secure: true
	});
	expect(cookies.find(({ value }) => value === 'sv')).toMatchObject({
		sameSite: 'Lax',
		secure: true
	});
});

import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// Example Ltd, with its administrator signed in, a schedule and Claude alone,
// which `providers.ts` describes, with no key secret and no key in `.env`.
test.use({ template: 'api-keys' });

test('with no key secret, the key’s field is disabled, and explains how to set one', async ({
	page
}) => {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	const field = (await showSection(page, 'Providers'))
		.getByRole('group', { name: 'Claude', exact: true })
		.getByLabel('API key');

	await expect(field).toBeDisabled();
	await expect(field).toHaveAccessibleDescription(
		'To enter a key here, set the key secret AI_VISIBILITY_KEY_SECRET in .env, such as with openssl rand -base64 32, and start the tool again. A key in .env works without it.'
	);
	await expect(page).toBeAccessible();
});

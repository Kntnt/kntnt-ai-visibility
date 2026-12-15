import { keyPlaying } from '#test/browser/playback-server.ts';
import { keySecret } from '#test/browser/providers.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// Example Ltd, with its administrator signed in, a schedule and Claude alone,
// which `providers.ts` describes, with a key secret, and Claude's key in
// `.env`, which wins over one entered in Settings.
test.use({
	template: 'api-keys',
	keySecret,
	apiKeys: { claude: keyPlaying('answer-without-search') }
});

test('a key in .env disables the key’s field, which says the key comes from .env', async ({
	page
}) => {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	const field = (await showSection(page, 'Providers'))
		.getByRole('group', { name: 'Claude', exact: true })
		.getByLabel('API key');

	await expect(field).toBeDisabled();
	await expect(field).toHaveAccessibleDescription(
		'The key comes from .env, and can’t be changed here.'
	);
	await expect(page).toBeAccessible();
});

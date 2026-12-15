import { expect, test } from '#test/browser/signed-in.ts';

// Destinations, with the administrator of Example Ltd signed in, and no key
// secret, which would seal the destinations' secrets.
test.use({ template: 'destinations' });

test('with no key secret, Add destination is disabled, and the page says that whoever runs the server must set one', async ({
	page
}) => {
	await page.goto('/destinations', { waitUntil: 'networkidle' });

	const add = page.getByRole('button', { name: 'Add destination' });
	await expect(add).toBeDisabled();
	await expect(add).toHaveAccessibleDescription(
		'No destination can be added until whoever runs the server sets the key secret AI_VISIBILITY_KEY_SECRET in .env, such as with openssl rand -base64 32, and starts the tool again, since each destination’s secret is stored encrypted with it.'
	);
	await expect(page).toBeAccessible();
});

test('with no key secret, the action that adds a destination refuses', async ({ page, app }) => {
	await page.goto('/destinations');

	const response = await page.request.post('/destinations?/add', {
		form: { name: 'Warehouse', address: 'https://93.184.215.14/' },
		headers: { origin: app.url, 'x-sveltekit-action': 'true' }
	});

	expect(await response.json()).toMatchObject({ type: 'failure', status: 409 });
});

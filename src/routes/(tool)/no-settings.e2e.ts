import { expect, test } from '#test/browser/signed-in.ts';

// An organisation made by the set-up page, with no settings imported, and
// its administrator signed in.
test.use({ template: 'no-settings' });

test('the Overview tells an administrator of an installation with no settings how to import them', async ({
	page
}) => {
	await page.goto('/');

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	const note = page.getByRole('region', { name: 'There are no settings yet' });
	await expect(note).toContainText(
		'The tool asks no questions until its settings are imported. Whoever runs the server writes them in a settings file, as settings.example.toml shows, and imports it with this command on the server:'
	);
	await expect(note).toContainText(
		'docker compose exec worker node src/worker/cli.ts import /settings/settings.toml'
	);
	await expect(note.getByRole('link', { name: 'The README says how.' })).toHaveAttribute(
		'href',
		'https://github.com/Kntnt/kntnt-ai-visibility#the-settings-file'
	);
	await expect(page.getByRole('region', { name: 'Exposure rate' })).toHaveCount(0);
	await expect(page.getByText('No answers in this period with these filters.')).toHaveCount(0);
	await expect(page).toBeAccessible();
});

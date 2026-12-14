import { expect, test } from '#test/browser/signed-in.ts';

// The example organisation, imported, with no runs, and its administrator signed in.
test.use({ template: 'administrator' });

test('with no runs yet, each part of Status says so, and the page doesn’t update itself', async ({
	page
}) => {
	const month = new Intl.DateTimeFormat('en-GB', {
		month: 'long',
		year: 'numeric',
		timeZone: 'Europe/London'
	}).format(new Date());

	await page.goto('/status');

	await expect(page.getByRole('region', { name: 'Runs', exact: true })).toContainText(
		'No runs in the last 14 days.'
	);
	await expect(page.getByRole('region', { name: 'Failed calls', exact: true })).toContainText(
		'No calls failed in the last 14 days.'
	);
	const analysis = page.getByRole('region', { name: 'Analysis', exact: true });
	await expect(analysis).toContainText('No answers await analysis.');
	await expect(analysis.getByRole('alert')).toHaveCount(0);
	await expect(page.getByRole('region', { name: `Use in ${month}`, exact: true })).toContainText(
		`No calls in ${month}.`
	);
	// The one table is the change records', which the import made.
	await expect(page.getByRole('table')).toHaveCount(1);
	const records = page.getByRole('region', { name: 'Change records', exact: true });
	await expect(records.getByRole('table')).toBeVisible();
	await expect(records.locator('tbody td:last-child').first()).toHaveText('The import');
	await expect(page.getByText(/updates itself/)).toHaveCount(0);
	await expect(page).toBeAccessible();
});

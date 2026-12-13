import { expect, test } from '#test/browser/signed-in.ts';

// The measurement over two years, from 1 July 2024 to 29 June 2026, that
// test/browser/measurement.ts describes, with the administrator signed in.
test.use({ template: 'measurement' });

/** Dates as the page writes a range of them in English, with thin spaces around the dash. */
const range = (first: string, last: string) => `${first}\u2009–\u2009${last}`;

test('the heading says what the Overview shows: the period, its length, and what it is compared with', async ({
	page
}) => {
	await page.goto('/?from=2026-01-01&to=2026-03-31');

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	await expect(
		page.getByText(
			`How often AI assistants mention or cite Example Ltd: ${range('1 Jan', '31 Mar 2026')} (90 days), compared with ${range('1 Jan', '31 Mar 2025')}.`,
			{ exact: true }
		)
	).toBeVisible();
});

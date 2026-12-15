import type { Page } from '@playwright/test';
import { expect, test } from '#test/browser/signed-in.ts';
import { day } from '#test/browser/too-large-for-excel.ts';

// The Download menu's refusal of an Excel file that would take more of the
// server's memory than the tool allows, over the answers of one day that
// test/browser/too-large-for-excel.ts describes, with the administrator
// signed in, in Swedish.
test.use({ template: 'too-large-for-excel', locale: 'sv-SE' });

/** The region of the page that holds its toasts. */
const toasts = (page: Page) => page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });

test('an Excel file that would take more of the server’s memory than the tool allows is refused, with a toast in the user’s language that says to choose a shorter period, CSV or JSON, once one has said that it is being made', async ({
	page
}) => {
	await page.goto(`/?from=${day}&to=${day}`, { waitUntil: 'networkidle' });
	// The server's answer is held back until the toast that says the file is
	// being made has been seen.
	let release = () => {};
	const released = new Promise<void>((resolve) => (release = resolve));
	const statuses: number[] = [];
	await page.route(/\/download\?.*format=xlsx/, async (route) => {
		const response = await route.fetch();
		statuses.push(response.status());
		await released;
		await route.fulfill({ response });
	});
	let downloads = 0;
	page.on('download', () => downloads++);

	await page.getByRole('button', { name: 'Ladda ner' }).click();
	await page
		.getByRole('menu')
		.getByRole('group', { name: 'Svaren' })
		.getByRole('menuitem', { name: 'Excel' })
		.click();

	await expect(toasts(page)).toContainText('Gör Excel-filen…');
	release();
	await expect(toasts(page)).toContainText(
		'Filen är för stor för Excel: att göra den skulle kräva mer av serverns minne än verktyget tillåter. Välj en kortare period, eller CSV eller JSON.'
	);
	await expect(toasts(page)).not.toContainText('Gör Excel-filen…');
	expect(statuses).toEqual([422]);
	expect(downloads).toBe(0);
});

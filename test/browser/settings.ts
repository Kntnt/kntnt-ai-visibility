import type { Locator, Page } from '@playwright/test';

/**
 * Shows a section of Settings, which shows one at a time, by choosing it in
 * the menu at its side, and gives the section, by its heading, as the menu
 * names it: in the page's language, such as `Questions` or `Frågor`. The
 * Users section holds the card that adds a user, too.
 *
 *     const schedule = await showSection(page, 'Schedule');
 */
export async function showSection(page: Page, name: string): Promise<Locator> {
	await page
		.getByRole('main')
		.getByRole('navigation')
		.getByRole('link', { name, exact: true })
		.click();
	return page.getByRole('region', { name, exact: true });
}

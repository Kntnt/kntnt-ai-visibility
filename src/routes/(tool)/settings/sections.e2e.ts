import type { Locator, Page } from '@playwright/test';
import { putBack } from '#test/browser/draft.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';

// The example organisation, with its administrator signed in, which
// `draft.ts` describes. Settings shows one section at a time, chosen in the
// menu at its side. Each test starts from the settings as the template has
// them.
test.use({ template: 'settings-draft' });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The sections of Settings, by their headings, in the menu's order. */
const sections = [
	'Organisation',
	'Schedule',
	'Providers',
	'Tracked brands',
	'Questions',
	'Groupings',
	'Users'
];

/** The menu of Settings' sections. */
function menu(page: Page): Locator {
	return page.getByRole('navigation', { name: 'Sections' });
}

/** A section of Settings, by its heading, if it is shown. */
function section(page: Page, name: string): Locator {
	return page.getByRole('region', { name, exact: true });
}

/** Opens Settings, once it has hydrated, so that its fields change the draft. */
async function openSettings(page: Page, address = '/settings'): Promise<void> {
	await page.goto(address, { waitUntil: 'networkidle' });
}

/**
 * Chooses a section, as `showSection` does, for a test that then goes back
 * or forward: it waits until the browser has told SvelteKit's router of the
 * fragment navigation, by `hashchange` at its next frame, when the router
 * records it in the history. Going back sooner, as no person could, would
 * find it unrecorded.
 */
async function choose(page: Page, name: string): Promise<void> {
	await page.evaluate(() => {
		const recorded = window as Window & { recorded?: boolean };
		recorded.recorded = false;
		addEventListener('hashchange', () => (recorded.recorded = true), { once: true });
	});
	await showSection(page, name);
	await page.waitForFunction(() => (window as Window & { recorded?: boolean }).recorded);
}

/** Expects Settings to show this section alone, marked in the menu as the one shown. */
async function expectShown(page: Page, shown: string): Promise<void> {
	for (const name of sections) {
		const link = menu(page).getByRole('link', { name, exact: true });
		if (name === shown) {
			await expect(section(page, name)).toBeVisible();
			await expect(link).toHaveAttribute('aria-current', 'page');
		} else {
			await expect(section(page, name)).toHaveCount(0);
			await expect(link).not.toHaveAttribute('aria-current');
		}
	}
}

test('a menu lists the sections of Settings, and Settings shows the one chosen alone, the first until one is', async ({
	page
}) => {
	await openSettings(page);
	await expect(menu(page).getByRole('link')).toHaveText(sections);
	await expectShown(page, 'Organisation');
	await expect(page).toBeAccessible();

	await showSection(page, 'Schedule');
	await expectShown(page, 'Schedule');
	await expect(page).toHaveURL(/\/settings#schedule$/);

	// Users holds the card that adds a user, too.
	await showSection(page, 'Users');
	await expectShown(page, 'Users');
	await expect(section(page, 'Add a user')).toBeVisible();
	await expect(page).toBeAccessible();
});

test('the address keeps the section chosen, so that a reload, the back button and a link keep it', async ({
	page
}) => {
	await openSettings(page);
	await choose(page, 'Questions');
	await choose(page, 'Groupings');
	await expect(page).toHaveURL(/\/settings#groupings$/);

	await page.reload({ waitUntil: 'networkidle' });
	await expectShown(page, 'Groupings');

	await page.goBack();
	await expect(page).toHaveURL(/\/settings#questions$/);
	await expectShown(page, 'Questions');
	await page.goBack();
	await expect(page).toHaveURL(/\/settings$/);
	await expectShown(page, 'Organisation');
	await page.goForward();
	await expectShown(page, 'Questions');

	await page.goto('/');
	await openSettings(page, '/settings#tracked-brands');
	await expectShown(page, 'Tracked brands');

	// A fragment that names no section shows the first.
	await openSettings(page, '/settings#nothing');
	await expectShown(page, 'Organisation');
});

test('switching between the sections loses nothing typed in them, nor the draft, and loads nothing and asks nothing', async ({
	page
}) => {
	await openSettings(page);
	const loads: string[] = [];
	page.on('request', (request) => {
		if (new URL(request.url()).pathname.endsWith('/__data.json')) loads.push(request.url());
	});
	const name = section(page, 'Organisation').getByLabel('Name', { exact: true });
	await name.fill('Example Group');

	// A domain's mode and a name not yet added, which the draft doesn't hold.
	const brands = await showSection(page, 'Tracked brands');
	const advanced = brands
		.getByRole('region', { name: 'Example Ltd', exact: true })
		.getByRole('group', { name: 'example.com', exact: true })
		.getByRole('switch', { name: 'Advanced' });
	await advanced.click();
	await brands.getByLabel('New competitor').fill('Acme');

	await choose(page, 'Organisation');
	await expect(name).toHaveValue('Example Group');
	await choose(page, 'Tracked brands');
	await expect(advanced).toBeChecked();
	await expect(brands.getByLabel('New competitor')).toHaveValue('Acme');

	await page.goBack();
	await expectShown(page, 'Organisation');
	await expect(name).toHaveValue('Example Group');
	await page.goForward();
	await expectShown(page, 'Tracked brands');

	await expect(page.getByRole('region', { name: 'Changes not saved' })).toContainText(
		'1 change is not saved'
	);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect(loads).toEqual([]);
});

test('the menu marks each section that holds changes not saved, or an error at a field, so that they can be found from any section', async ({
	page
}) => {
	await openSettings(page);
	const link = (name: string) => menu(page).getByRole('link', { name, exact: true });
	for (const name of sections) await expect(link(name)).toHaveAccessibleDescription('');

	// An organisation with no name breaks a rule, as the draft's check finds.
	const name = section(page, 'Organisation').getByLabel('Name', { exact: true });
	await name.fill('');
	const schedule = await showSection(page, 'Schedule');
	await schedule.getByLabel('Times a week').selectOption('4');
	await showSection(page, 'Questions');
	await expect(link('Organisation')).toHaveAccessibleDescription(
		'Changes not saved Errors to put right'
	);
	await expect(link('Schedule')).toHaveAccessibleDescription('Changes not saved');
	for (const other of ['Providers', 'Tracked brands', 'Questions', 'Groupings', 'Users']) {
		await expect(link(other)).toHaveAccessibleDescription('');
	}
	await expect(page).toBeAccessible();

	// Put right, it is a change alone; changed back, it is none.
	await showSection(page, 'Organisation');
	await name.fill('Example Group');
	await expect(link('Organisation')).toHaveAccessibleDescription('Changes not saved');
	await name.fill('Example Ltd');
	await expect(link('Organisation')).toHaveAccessibleDescription('');

	// Users, outside the draft, has an error where adding a user fails.
	const users = await showSection(page, 'Users');
	await expect(users).toBeVisible();
	await section(page, 'Add a user').getByRole('button', { name: 'Add user' }).click();
	await expect(section(page, 'Add a user').getByLabel('Name')).toHaveAccessibleDescription(
		/Give the user’s name/
	);
	await showSection(page, 'Organisation');
	await expect(link('Users')).toHaveAccessibleDescription('Errors to put right');
	await expect(link('Schedule')).toHaveAccessibleDescription('Changes not saved');
});

test('the menu is reached and used with the keyboard', async ({ page }) => {
	await openSettings(page);
	await page.getByRole('banner').getByRole('button', { name: 'Ada Lovelace' }).focus();

	await page.keyboard.press('Tab');
	await expect(menu(page).getByRole('link', { name: 'Organisation' })).toBeFocused();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	const providers = menu(page).getByRole('link', { name: 'Providers' });
	await expect(providers).toBeFocused();
	// With a focus ring, drawn as a shadow.
	expect(await providers.evaluate((link) => getComputedStyle(link).boxShadow)).not.toBe('none');

	await page.keyboard.press('Enter');
	await expectShown(page, 'Providers');
	await expect(providers).toBeFocused();
});

test.describe('on a phone', () => {
	test.use({ viewport: { width: 375, height: 667 } });

	test('the menu is above the section, which still starts on the screen', async ({ page }) => {
		await openSettings(page, '/settings#questions');
		const questions = section(page, 'Questions');

		const above = (await menu(page).boundingBox())!;
		const shown = (await questions.boundingBox())!;
		expect(above.y + above.height).toBeLessThanOrEqual(shown.y);
		await expect(questions.getByRole('heading', { name: 'Questions' })).toBeInViewport();
		await expect(questions.getByRole('listitem').first()).toBeInViewport();
		// Nothing is wider than the screen.
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
		await expect(page).toBeAccessible();
	});
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the menu and its marks are in Swedish, and on a phone too the section starts on the screen', async ({
		page
	}) => {
		await openSettings(page);
		const swedish = page.getByRole('navigation', { name: 'Avsnitt' });
		await expect(swedish.getByRole('link')).toHaveText([
			'Organisation',
			'Schema',
			'Leverantörer',
			'Bevakade varumärken',
			'Frågor',
			'Grupperingar',
			'Användare'
		]);
		await page
			.getByRole('region', { name: 'Organisation', exact: true })
			.getByLabel('Namn', { exact: true })
			.fill('');
		const brands = await showSection(page, 'Bevakade varumärken');
		await expect(brands).toBeVisible();
		await expect(swedish.getByRole('link', { name: 'Bevakade varumärken' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(swedish.getByRole('link', { name: 'Organisation' })).toHaveAccessibleDescription(
			'Ändringar som inte är sparade Fel att rätta'
		);
		await expect(page).toBeAccessible();

		await page.setViewportSize({ width: 375, height: 667 });
		await expect(brands.getByRole('heading', { name: 'Bevakade varumärken' })).toBeInViewport();
		expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375);
	});
});

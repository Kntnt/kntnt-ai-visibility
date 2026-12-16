import type { Browser, Page } from '@playwright/test';
import { addDestination as storeDestination } from '#lib/server/destinations.ts';
import {
	card,
	fillDestination,
	firstAnswerDay,
	keySecret,
	organisationId,
	putBack,
	storedDestinations
} from '#test/browser/destinations.ts';
import { expect, test, type App } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';
import { signIn } from '#test/browser/users.ts';

// Destinations when the sign-in has ended, with the administrator of Example
// Ltd, a key secret set and a few answers, which `destinations.ts` describes.
// Each test signs in with a session of its own, and ends it from another
// browser that holds it. Each starts with no destination.
test.use({ template: 'destinations', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** Signs the administrator in, and opens Destinations, once it has hydrated. */
async function openDestinations(page: Page): Promise<void> {
	await signIn(page, administrator.email, administrator.password);
	await page.goto('/destinations', { waitUntil: 'networkidle' });
}

/**
 * Ends the page's session, as signing out does in another browser that holds
 * it, so that the page's next request comes without a valid session.
 */
async function endSession(page: Page, browser: Browser, app: App): Promise<void> {
	const other = await browser.newContext({
		baseURL: app.url,
		storageState: await page.context().storageState()
	});
	await other.request.post('/sign-in?/signOut', { form: {}, headers: { origin: app.url } });
	await other.close();
}

/** Signs in again as the administrator in the dialog that the page shows. */
async function signInAgain(page: Page): Promise<void> {
	const dialog = page.getByRole('dialog', { name: 'Your sign-in has ended' });
	await expect(dialog.getByLabel('Email')).toHaveValue(administrator.email);
	await dialog.getByLabel('Password').fill(administrator.password);
	await dialog.getByRole('button', { name: 'Sign in' }).click();
	await expect(dialog).toBeHidden();
}

test('the dialog that adds a destination keeps what was typed while the user signs in again, and then adds it', async ({
	page,
	app,
	browser,
	receiver
}) => {
	await openDestinations(page);
	await page.getByRole('button', { name: 'Add destination' }).click();
	const adding = page.getByRole('dialog', { name: 'Add destination' });
	const address = `${receiver.url}/deliveries`;
	await fillDestination(adding, {
		name: 'Warehouse',
		address,
		answers: false,
		revisions: 'Keep what was delivered'
	});
	await endSession(page, browser, app);

	await adding.getByRole('button', { name: 'Add destination' }).click();

	await expect(page.getByRole('dialog', { name: 'Your sign-in has ended' })).toBeVisible();
	await expect(page).toHaveURL(`${app.url}/destinations`);
	await expect(page).toBeAccessible();
	expect(await storedDestinations(app.database.db)).toEqual([]);

	await signInAgain(page);

	const shown = page.getByRole('dialog', { name: 'Warehouse is added' });
	await expect(shown).toBeVisible();
	await shown.getByRole('button', { name: 'Done' }).click();
	const [stored] = await storedDestinations(app.database.db);
	expect(stored).toMatchObject({ name: 'Warehouse', address, getsAnswers: false });
	expect(stored.getsRevisions).toBe(false);
	await expect(card(page, 'Warehouse')).toContainText('Keep what was delivered');
});

test('a card’s action is made once the user has signed in again, as switching a destination off', async ({
	page,
	app,
	browser,
	receiver
}) => {
	await storeDestination(app.database.db, {
		organisationId: await organisationId(app.database.db),
		by: { id: 'someone', name: 'Ada Lovelace' },
		at: new Date(),
		values: {
			name: 'Warehouse',
			address: `${receiver.url}/deliveries`,
			getsAnswers: true,
			getsRevisions: true
		},
		firstDay: firstAnswerDay,
		keySecret
	});
	await openDestinations(page);
	await endSession(page, browser, app);

	await card(page, 'Warehouse').getByRole('switch').click();
	await signInAgain(page);

	await expect(
		page.getByText('Warehouse is switched off, and gets nothing until it is switched on again.')
	).toBeVisible();
	await expect(card(page, 'Warehouse').getByRole('switch')).not.toBeChecked();
	const [stored] = await storedDestinations(app.database.db);
	expect(stored.switchedOn).toBe(false);
});

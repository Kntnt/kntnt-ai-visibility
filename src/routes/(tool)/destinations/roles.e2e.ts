import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { addDestination as storeDestination } from '#lib/server/destinations.ts';
import {
	addDestination,
	card,
	fillDestination,
	keySecret,
	organisationId,
	putBack,
	storedDestinations
} from '#test/browser/destinations.ts';
import { expect, test, type App } from '#test/browser/test.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
import packageJson from '../../../../package.json' with { type: 'json' };

// Destinations, as each role finds it: an administrator and an integrator
// connect the destinations, and an observer is refused the page and its
// actions. The organisation is Example Ltd, with a key secret set, which
// `destinations.ts` describes, to which the tests add users of their own.
test.use({ template: 'destinations', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

const password = 'a password long enough';

/** The Destinations tab of the page's header. */
const destinationsTab = (page: Page) =>
	page.getByRole('banner').getByRole('link', { name: 'Destinations' });

/** Adds a destination as someone else has, and gives its id. */
async function stored(app: App, name: string): Promise<string> {
	const added = await storeDestination(app.database.db, {
		organisationId: await organisationId(app.database.db),
		by: { id: 'someone', name: 'Ada Lovelace' },
		at: new Date(),
		values: { name, address: 'https://93.184.215.14/', getsAnswers: true, getsRevisions: true },
		firstDay: '2026-03-02',
		keySecret
	});
	if (added.status !== 'added') throw new Error(`${name} is in use.`);
	return added.id;
}

test('an integrator finds Destinations in the header, with its link to the guide to writing a receiver, and adds, changes, switches off and removes a destination, but finds no Settings', async ({
	page,
	app,
	receiver
}) => {
	const grace = await addTestUser(app, { name: 'Grace Hopper', role: 'integrator', password });
	await signIn(page, grace.email, password);
	await expect(page.getByRole('banner').getByRole('link', { name: 'Settings' })).toHaveCount(0);

	await destinationsTab(page).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinations');
	await expect(destinationsTab(page)).toHaveAttribute('aria-current', 'page');
	await expect(
		page.getByRole('link', {
			name: 'The guide to writing a receiver gives the format of the deliveries.'
		})
	).toHaveAttribute(
		'href',
		`https://github.com/konzilo/konzilo-ai-visibility/blob/v${packageJson.version}/docs/receivers.md`
	);
	await page.waitForLoadState('networkidle');
	await addDestination(page, { name: 'Warehouse', address: receiver.url });
	await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
	await expect(card(page, 'Warehouse')).toContainText(/Changed .+ by Grace Hopper/);

	await card(page, 'Warehouse').getByRole('button', { name: 'Change Warehouse' }).click();
	const changing = page.getByRole('dialog', { name: 'Change Warehouse' });
	await fillDestination(changing, { name: 'Store', revisions: 'Keep what was delivered' });
	await changing.getByRole('button', { name: 'Save' }).click();
	await expect(card(page, 'Store')).toContainText('Keep what was delivered');
	await card(page, 'Store').getByRole('switch').click();
	await expect(card(page, 'Store')).toContainText('Switched off');
	await card(page, 'Store').getByRole('button', { name: 'Remove Store' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click();
	await expect(card(page, 'Store')).toHaveCount(0);
	expect(await storedDestinations(app.database.db)).toEqual([]);
	await expect(page).toBeAccessible();
});

test('an observer finds no Destinations in the header, and is refused the page and each of its actions with 403', async ({
	page,
	app
}) => {
	const id = await stored(app, 'Warehouse');
	const alan = await addTestUser(app, { name: 'Alan Turing', password });
	await signIn(page, alan.email, password);

	await expect(destinationsTab(page)).toHaveCount(0);
	const refused = await page.goto('/destinations');
	expect(refused?.status()).toBe(403);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Access refused');
	for (const action of [
		'add',
		'change',
		'switch',
		'remove',
		'secret',
		'newSecret',
		'test',
		'sendAgain',
		'update'
	]) {
		const response = await page.request.post(`/destinations?/${action}`, {
			form: {
				destination: id,
				name: 'Taken',
				address: 'https://93.184.215.14/',
				on: 'false',
				day: '2026-03-02'
			},
			headers: { origin: app.url }
		});
		expect(response.status(), action).toBe(403);
		expect(await response.text(), action).not.toContain('whsec_');
	}
	expect(await storedDestinations(app.database.db)).toMatchObject([
		{ name: 'Warehouse', switchedOn: true, nextDay: '2026-03-02', changedBy: { id: 'someone' } }
	]);
});

test('an integrator made an observer while Destinations is open is told that their role doesn’t allow switching a destination off, which stays on', async ({
	page,
	app
}) => {
	await stored(app, 'Warehouse');
	const grace = await addTestUser(app, { name: 'Grace Hopper', role: 'integrator', password });
	await signIn(page, grace.email, password);
	await page.goto('/destinations', { waitUntil: 'networkidle' });
	await app.database.db.execute(
		sql`update member set role = 'observer' where user_id = (select id from "user" where email = ${grace.email})`
	);

	const toggle = card(page, 'Warehouse').getByRole('switch', { name: 'Switched on: Warehouse' });
	await toggle.click();

	await expect(
		page
			.getByRole('region', { name: /^Notifications/ })
			.getByRole('listitem')
			.filter({ hasText: 'Warehouse could not be switched off.' })
	).toContainText('Your role does not allow this. An administrator can change it.');
	await expect(toggle).toBeChecked();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinations');
	expect(await storedDestinations(app.database.db)).toMatchObject([{ switchedOn: true }]);
});

test('an administrator demoted to observer is refused Destinations at their next request', async ({
	page,
	app
}) => {
	const ada = await addTestUser(app, { name: 'Ada Byron', role: 'administrator', password });
	await signIn(page, ada.email, password);
	expect((await page.goto('/destinations'))?.status()).toBe(200);

	await app.database.db.execute(
		sql`update member set role = 'observer' where user_id = (select id from "user" where email = ${ada.email})`
	);

	expect((await page.goto('/destinations'))?.status()).toBe(403);
});

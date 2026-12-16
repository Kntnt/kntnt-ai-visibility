import type { Locator, Page } from '@playwright/test';
import { count } from 'drizzle-orm';
import { dayIn } from '#lib/server/clock.ts';
import { changeRecord, destination } from '#lib/server/db/schema.ts';
import { command } from '#test/browser/commands.ts';
import {
	addDestination,
	card,
	fillDestination,
	firstAnswerDay,
	keySecret,
	putBack,
	shownOf,
	storedDestinations
} from '#test/browser/destinations.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { startReceiver } from '#test/receiver.ts';
import { sealSecret } from '../../../worker/destinations/secret.ts';
import packageJson from '../../../../package.json' with { type: 'json' };

// Destinations, with the administrator of Example Ltd, in London, signed in,
// a key secret set and a few answers, the first on `firstAnswerDay`, which
// `destinations.ts` describes. The app allows private destinations, as the
// tests' apps do, so that it reaches the fake receiver that a test asks for
// on the machine's own loopback address. Each test starts with no destination.
test.use({ template: 'destinations', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** Today in London, as the app reckons it, written as the page writes a date. */
const today = () =>
	new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' }).format(
		new Date(`${dayIn('Europe/London', new Date())}T00:00:00Z`)
	);

/** The guide to writing a receiver, at the tag of the release that runs. */
const receiversGuide = `https://github.com/Kntnt/kntnt-ai-visibility/blob/v${packageJson.version}/docs/receivers.md`;

/** Opens Destinations by its tab in the page's header, once it has hydrated. */
async function openDestinations(page: Page): Promise<void> {
	await page.goto('/', { waitUntil: 'networkidle' });
	await page.getByRole('banner').getByRole('link', { name: 'Destinations' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinations');
	await page.waitForLoadState('networkidle');
}

/** The dialog that shows a secret, with the secret it shows. */
async function secretShown(
	page: Page,
	title: string
): Promise<{ dialog: Locator; secret: string }> {
	const dialog = page.getByRole('dialog', { name: title });
	await expect(dialog.getByTestId('secret')).toHaveText(/^whsec_[A-Za-z0-9+/]{43}=$/);
	return { dialog, secret: (await dialog.getByTestId('secret').textContent())!.trim() };
}

/** The region of the page that holds its toasts. */
const toasts = (page: Page) => page.getByRole('region', { name: /^Notifications/ });

/** Adds a destination at the receiver, as preselected, and closes the dialog that shows its secret, which it gives. */
async function added(page: Page, name: string, address: string): Promise<string> {
	await addDestination(page, { name, address });
	const { dialog, secret } = await secretShown(page, `${name} is added`);
	await dialog.getByRole('button', { name: 'Done' }).click();
	return secret;
}

test('an administrator adds a destination, which shows its secret, stored encrypted, from today, with the answers and the revisions', async ({
	page,
	app,
	receiver
}) => {
	const { db } = app.database;
	const [{ records }] = await db.select({ records: count() }).from(changeRecord);
	await openDestinations(page);
	await expect(page.getByText('No destination is connected yet.')).toBeVisible();

	await page.getByRole('button', { name: 'Add destination' }).click();
	const adding = page.getByRole('dialog', { name: 'Add destination' });
	await expect(adding.getByRole('radio', { name: `Today, ${today()}` })).toBeChecked();
	await expect(adding.getByRole('checkbox', { name: 'Deliver the answers' })).toBeChecked();
	await expect(adding.getByRole('radio', { name: 'Send revisions' })).toBeChecked();
	await expect(adding.getByRole('radio', { name: 'Send revisions' })).toHaveAccessibleDescription(
		'A day already delivered is delivered again when it changes, such as after a new name variant, so that the store agrees with the Overview.'
	);
	await expect(page).toBeAccessible();
	await fillDestination(adding, { name: 'Warehouse', address: `${receiver.url}/deliveries` });
	await adding.getByRole('button', { name: 'Add destination' }).click();

	const { dialog, secret } = await secretShown(page, 'Warehouse is added');
	await expect(page).toBeAccessible();
	await dialog.getByRole('button', { name: 'Done' }).click();
	expect(await shownOf(card(page, 'Warehouse'))).toEqual({
		Address: `${receiver.url}/deliveries`,
		'First day': today(),
		Answers: 'Delivered, with their hits',
		Revisions: 'Send revisions',
		'Last day delivered': 'None yet',
		'Days waiting': '0',
		'Last delivered': 'Never',
		Secret: 'Stored encrypted, and shown when asked for.'
	});
	await expect(card(page, 'Warehouse')).toContainText(/Changed .+ by Ada Lovelace/);
	await expect(card(page, 'Warehouse').getByRole('switch')).toBeChecked();
	await expect(page.locator('body')).not.toContainText(secret);
	await expect(page).toBeAccessible();

	const [stored] = await storedDestinations(db);
	expect(stored).toMatchObject({
		name: 'Warehouse',
		switchedOn: true,
		getsAnswers: true,
		getsRevisions: true,
		firstDay: dayIn('Europe/London', new Date()),
		nextDay: dayIn('Europe/London', new Date()),
		attempts: 0,
		failingSince: null,
		changedBy: { name: 'Ada Lovelace' }
	});
	expect(stored.sealedSecret).toMatch(/^v1:/);
	expect(stored.sealedSecret).not.toContain(secret.slice(6, 20));
	expect(await db.select({ records: count() }).from(changeRecord)).toEqual([{ records }]);
	const settings = await command(app, 'settings');
	expect(settings).toContain('Example Ltd');
	expect(settings).not.toContain('Warehouse');
	expect(settings).not.toContain(receiver.url);
});

test('a destination’s first day can be the first day with an answer, or a day of one’s choice no earlier', async ({
	page,
	app,
	receiver
}) => {
	await openDestinations(page);

	await addDestination(page, {
		name: 'History',
		address: receiver.url,
		firstDay: 'The first day with an answer, 2 Mar 2026'
	});
	await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
	const tooEarly = await addDestination(page, {
		name: 'Chosen',
		address: receiver.url,
		firstDay: 'A day of my choice',
		day: '2026-03-01'
	});
	await expect(tooEarly.getByLabel('The day')).toHaveAccessibleDescription(
		'Choose a day no earlier than 2 Mar 2026, the first day with an answer.'
	);
	await expect(page).toBeAccessible();
	await fillDestination(tooEarly, { day: '2026-06-15' });
	await tooEarly.getByRole('button', { name: 'Add destination' }).click();
	await page
		.getByRole('dialog', { name: 'Chosen is added' })
		.getByRole('button', { name: 'Done' })
		.click();

	expect((await shownOf(card(page, 'History')))['First day']).toBe('2 Mar 2026');
	expect((await shownOf(card(page, 'Chosen')))['First day']).toBe('15 Jun 2026');
	expect(
		(await storedDestinations(app.database.db)).map(({ name, firstDay, nextDay }) => ({
			name,
			firstDay,
			nextDay
		}))
	).toEqual([
		{ name: 'Chosen', firstDay: '2026-06-15', nextDay: '2026-06-15' },
		{ name: 'History', firstDay: firstAnswerDay, nextDay: firstAnswerDay }
	]);
});

test('a destination that leaves out the answers and keeps what was delivered says so, and can be changed', async ({
	page,
	app,
	receiver
}) => {
	await openDestinations(page);
	await addDestination(page, {
		name: 'Counts only',
		address: receiver.url,
		answers: false,
		revisions: 'Keep what was delivered'
	});
	await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();
	expect(await shownOf(card(page, 'Counts only'))).toMatchObject({
		Answers: 'Left out',
		Revisions: 'Keep what was delivered'
	});

	await card(page, 'Counts only').getByRole('button', { name: 'Change Counts only' }).click();
	const changing = page.getByRole('dialog', { name: 'Change Counts only' });
	await expect(changing.getByRole('checkbox', { name: 'Deliver the answers' })).not.toBeChecked();
	await expect(changing.getByRole('radio', { name: 'Keep what was delivered' })).toBeChecked();
	await expect(changing.getByRole('radio', { name: /^Today/ })).toHaveCount(0);
	await expect(page).toBeAccessible();
	await fillDestination(changing, {
		name: 'Everything',
		address: `${receiver.url}/moved`,
		answers: true,
		revisions: 'Send revisions'
	});
	await changing.getByRole('button', { name: 'Save' }).click();

	await expect(toasts(page)).toContainText('Everything is saved.');
	expect(await shownOf(card(page, 'Everything'))).toMatchObject({
		Address: `${receiver.url}/moved`,
		Answers: 'Delivered, with their hits',
		Revisions: 'Send revisions'
	});
	expect(await storedDestinations(app.database.db)).toMatchObject([
		{
			name: 'Everything',
			getsAnswers: true,
			getsRevisions: true,
			nextDay: dayIn('Europe/London', new Date())
		}
	]);
});

test('a name another destination has, in any case, is refused', async ({ page, receiver }) => {
	await openDestinations(page);
	await added(page, 'Warehouse', receiver.url);

	const dialog = await addDestination(page, { name: 'warehouse', address: receiver.url });

	await expect(dialog.getByLabel('Name')).toHaveAccessibleDescription(
		'Another destination has this name.'
	);
});

// The tests give no address whose host would be resolved, so that none asks
// the DNS; the address check's own tests give the rest.
test.describe('an address refused', () => {
	for (const { address, says } of [
		{ address: '', says: 'Enter a web address, such as https://receiver.example.com/deliveries.' },
		{
			address: 'receiver.example.com/deliveries',
			says: 'Enter a web address, such as https://receiver.example.com/deliveries.'
		},
		{ address: 'ftp://127.0.0.1/', says: 'The address must begin with https://.' },
		{
			address: 'http://someone:password@127.0.0.1/',
			says: 'The address may hold no user name or password.'
		}
	]) {
		test(`“${address}” gets an error at its field`, async ({ page, app }) => {
			await openDestinations(page);

			const dialog = await addDestination(page, { name: 'Warehouse', address });

			await expect(dialog.getByLabel('Address')).toHaveAccessibleDescription(
				`The receiver’s https address, such as https://receiver.example.com/deliveries. ${says}`
			);
			expect(await storedDestinations(app.database.db)).toEqual([]);
		});
	}
});

test('a test delivery reaches the receiver, signed with the secret, and the card says what the receiver answered', async ({
	page,
	receiver
}) => {
	await openDestinations(page);
	await added(page, 'Warehouse', `${receiver.url}/deliveries`);
	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Show the secret of Warehouse' })
		.click();
	const { dialog, secret } = await secretShown(page, 'The secret of Warehouse');
	await expect(page).toBeAccessible();
	await dialog.getByRole('button', { name: 'Done' }).click();

	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Send a test delivery to Warehouse' })
		.click();

	await expect(card(page, 'Warehouse').getByRole('status')).toHaveText(
		/^The receiver took the test delivery, with the status 204, in \d+ ms\.$/
	);
	expect(receiver.received.map(({ path }) => path)).toEqual(['/deliveries']);
	expect(receiver.deliveries(secret)).toEqual([
		{
			id: expect.stringMatching(/^[0-9a-f-]{36}$/),
			body: {
				version: 1,
				kind: 'test',
				organisation: {
					slug: 'example',
					name: 'Example Ltd',
					timeZone: 'Europe/London',
					measurementStart: '2027-01-01'
				}
			}
		}
	]);
});

test('a test delivery that the receiver refuses, or can’t take, says why, never what the receiver answered', async ({
	page,
	receiver
}) => {
	await openDestinations(page);
	await added(page, 'Warehouse', receiver.url);
	const sendTest = card(page, 'Warehouse').getByRole('button', {
		name: 'Send a test delivery to Warehouse'
	});
	const status = card(page, 'Warehouse').getByRole('status');

	receiver.answerWith({ status: 500, body: 'Behind the address: a stack trace' });
	await sendTest.click();
	await expect(status).toHaveText(
		/^The receiver didn’t take the test delivery: it answered with the status 500, in \d+ ms, and only a status of 2xx takes a delivery\.$/
	);
	await expect(page.locator('body')).not.toContainText('stack trace');

	receiver.answerWith({ status: 302, location: 'https://elsewhere.example.com/' });
	await sendTest.click();
	await expect(status).toContainText('it answered with the status 302');

	receiver.answerWith('hang up');
	await sendTest.click();
	await expect(status).toHaveText(
		/^The test delivery couldn’t be sent: ECONNRESET, after \d+ ms\.$/
	);
	await expect(page).toBeAccessible();
});

test('a test delivery that the receiver never answers gives up after 30 seconds', async ({
	page,
	receiver
}) => {
	test.setTimeout(90_000);
	await openDestinations(page);
	await added(page, 'Warehouse', receiver.url);
	receiver.answerWith('no answer');

	const sendTest = card(page, 'Warehouse').getByRole('button', {
		name: 'Send a test delivery to Warehouse'
	});
	await sendTest.click();

	await expect(sendTest).toHaveText('Sending…');
	await expect(sendTest).toBeDisabled();
	await expect(card(page, 'Warehouse').getByRole('status')).toHaveText(
		'The receiver didn’t answer the test delivery within 30 seconds.',
		{ timeout: 45_000 }
	);
	await expect(sendTest).toHaveText('Send a test delivery');
});

test('a test delivery from the dialog that changes a destination goes to the address entered, before saving', async ({
	page,
	app,
	receiver
}) => {
	const moved = await startReceiver();
	try {
		await openDestinations(page);
		await added(page, 'Warehouse', receiver.url);
		await card(page, 'Warehouse').getByRole('button', { name: 'Change Warehouse' }).click();
		const dialog = page.getByRole('dialog', { name: 'Change Warehouse' });

		await fillDestination(dialog, { address: `${moved.url}/new` });
		await dialog.getByRole('button', { name: 'Send a test delivery' }).click();

		await expect(dialog.getByRole('status')).toContainText('The receiver took the test delivery');
		expect(moved.received.map(({ path }) => path)).toEqual(['/new']);
		expect(receiver.received).toEqual([]);
		await expect(page).toBeAccessible();
		await dialog.getByRole('button', { name: 'Cancel' }).click();
		expect(await storedDestinations(app.database.db)).toMatchObject([{ address: receiver.url }]);
	} finally {
		await moved.stop();
	}
});

test('a destination is switched off, and on again, at once', async ({ page, app, receiver }) => {
	await openDestinations(page);
	await added(page, 'Warehouse', receiver.url);
	const toggle = card(page, 'Warehouse').getByRole('switch', { name: 'Switched on: Warehouse' });

	await toggle.click();

	await expect(toasts(page)).toContainText(
		'Warehouse is switched off, and gets nothing until it is switched on again.'
	);
	await expect(toggle).not.toBeChecked();
	await expect(card(page, 'Warehouse')).toContainText('Switched off');
	expect(await storedDestinations(app.database.db)).toMatchObject([{ switchedOn: false }]);
	await expect(page).toBeAccessible();

	await toggle.click();

	await expect(toasts(page)).toContainText(
		'Warehouse is switched on, and goes on where it stopped.'
	);
	await expect(toggle).toBeChecked();
	expect(await storedDestinations(app.database.db)).toMatchObject([{ switchedOn: true }]);
});

test('a new secret, made after confirming, replaces the old one at once', async ({
	page,
	app,
	receiver
}) => {
	await openDestinations(page);
	const old = await added(page, 'Warehouse', receiver.url);
	const [before] = await storedDestinations(app.database.db);

	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Make a new secret for Warehouse' })
		.click();
	const asking = page.getByRole('dialog', { name: 'Make a new secret for Warehouse?' });
	await expect(asking).toContainText('The old secret stops at once');
	await expect(page).toBeAccessible();
	await asking.getByRole('button', { name: 'Make a new secret' }).click();

	const { dialog, secret } = await secretShown(page, 'The new secret of Warehouse');
	expect(secret).not.toBe(old);
	await dialog.getByRole('button', { name: 'Done' }).click();
	const [after] = await storedDestinations(app.database.db);
	expect(after.sealedSecret).not.toBe(before.sealedSecret);
	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Send a test delivery to Warehouse' })
		.click();
	await expect(card(page, 'Warehouse').getByRole('status')).toContainText('took the test delivery');
	expect(receiver.deliveries(secret)).toHaveLength(1);
	expect(() => receiver.deliveries(old)).toThrow();
});

test('a destination is removed after confirming, and not before', async ({
	page,
	app,
	receiver
}) => {
	await openDestinations(page);
	await added(page, 'Warehouse', receiver.url);
	const remove = card(page, 'Warehouse').getByRole('button', { name: 'Remove Warehouse' });

	await remove.click();
	const asking = page.getByRole('dialog', { name: 'Remove Warehouse?' });
	await expect(asking).toContainText('Nothing more is sent to it.');
	await expect(page).toBeAccessible();
	await asking.getByRole('button', { name: 'Cancel' }).click();
	expect(await storedDestinations(app.database.db)).toHaveLength(1);

	await remove.click();
	await asking.getByRole('button', { name: 'Remove' }).click();

	await expect(toasts(page)).toContainText('Warehouse is removed.');
	await expect(card(page, 'Warehouse')).toHaveCount(0);
	await expect(page.getByText('No destination is connected yet.')).toBeVisible();
	expect(await storedDestinations(app.database.db)).toEqual([]);
});

test('a secret that can’t be read, as after the key secret changed, says so, and a new secret mends it', async ({
	page,
	app,
	receiver
}) => {
	await openDestinations(page);
	await added(page, 'Warehouse', receiver.url);
	const [{ id }] = await storedDestinations(app.database.db);
	await app.database.db
		.update(destination)
		.set({ sealedSecret: sealSecret('the key secret before it was changed', id, 'whsec_old') });
	await page.reload({ waitUntil: 'networkidle' });

	expect((await shownOf(card(page, 'Warehouse'))).Secret).toBe(
		'The secret can’t be read, since the key secret has changed, so nothing can be delivered. Make a new secret, and give it to the receiver.'
	);
	await expect(
		card(page, 'Warehouse').getByRole('button', { name: 'Show the secret of Warehouse' })
	).toBeDisabled();
	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Send a test delivery to Warehouse' })
		.click();
	await expect(card(page, 'Warehouse').getByRole('status')).toHaveText(
		'The test delivery couldn’t be signed, since the secret can’t be read. Make a new secret.'
	);
	expect(receiver.received).toEqual([]);
	await expect(page).toBeAccessible();

	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Make a new secret for Warehouse' })
		.click();
	await page
		.getByRole('dialog', { name: 'Make a new secret for Warehouse?' })
		.getByRole('button', { name: 'Make a new secret' })
		.click();
	await page.getByRole('dialog').getByRole('button', { name: 'Done' }).click();

	expect((await shownOf(card(page, 'Warehouse'))).Secret).toBe(
		'Stored encrypted, and shown when asked for.'
	);
});

test('Destinations prints its destinations without their controls, and never a secret', async ({
	page,
	receiver
}) => {
	await openDestinations(page);
	const secret = await added(page, 'Warehouse', receiver.url);
	const controls = card(page, 'Warehouse').getByRole('button');
	await expect(controls).toHaveCount(6);
	await expect(card(page, 'Warehouse').locator('[data-slot="badge"]')).toBeHidden();

	await page.emulateMedia({ media: 'print' });

	await expect(page.locator('[data-print="header"]')).toContainText('Destinations');
	await expect(page.getByRole('banner')).toBeHidden();
	await expect(page.getByRole('heading', { level: 1, name: 'Destinations' })).toBeVisible();
	await expect(card(page, 'Warehouse')).toBeVisible();
	await expect(card(page, 'Warehouse')).toContainText(receiver.url);
	await expect(card(page, 'Warehouse').locator('[data-slot="badge"]')).toHaveText('Switched on');
	await expect(card(page, 'Warehouse').locator('[data-slot="badge"]')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add destination' })).toBeHidden();
	for (const control of await controls.all()) await expect(control).toBeHidden();
	await expect(card(page, 'Warehouse').getByRole('switch')).toBeHidden();
	await expect(page.locator('body')).not.toContainText(secret);
});

test('Destinations links to the guide to writing a receiver at the tag of the release that runs, in a tab of its own, and doesn’t print the link', async ({
	page,
	context
}) => {
	await context.route('https://github.com/**', (route) =>
		route.fulfill({ contentType: 'text/html', body: '<title>A guide</title>' })
	);
	await openDestinations(page);
	const guide = page.getByRole('link', {
		name: 'The guide to writing a receiver gives the format of the deliveries.'
	});
	await expect(guide).toHaveAttribute('href', receiversGuide);

	const opened = context.waitForEvent('page');
	await guide.click();
	await expect(await opened).toHaveURL(receiversGuide);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinations');

	await page.emulateMedia({ media: 'print' });
	await expect(page.getByRole('heading', { level: 1, name: 'Destinations' })).toBeVisible();
	await expect(guide).toBeHidden();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('Destinations speaks Swedish, its dialogs too', async ({ page, receiver }) => {
		await page.goto('/', { waitUntil: 'networkidle' });
		await page.getByRole('banner').getByRole('link', { name: 'Destinationer' }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinationer');
		await expect(page.getByText('Ingen destination är inkopplad än.')).toBeVisible();
		await expect(
			page.getByRole('link', {
				name: 'Leveransernas format står i guiden om att skriva en mottagare.'
			})
		).toHaveAttribute('href', receiversGuide);
		await page.waitForLoadState('networkidle');

		await page.getByRole('button', { name: 'Lägg till destination' }).click();
		const adding = page.getByRole('dialog', { name: 'Lägg till destination' });
		await expect(adding.getByRole('radio', { name: /^I dag, / })).toBeChecked();
		await expect(adding.getByRole('radio', { name: 'Skicka revideringar' })).toBeChecked();
		await expect(
			adding.getByRole('radio', { name: 'Behåll det som har levererats' })
		).toBeVisible();
		await adding.getByLabel('Namn').fill('Lager');
		await adding.getByLabel('Adress').fill('ftp://127.0.0.1/');
		await adding.getByRole('button', { name: 'Lägg till destination' }).click();
		await expect(adding.getByLabel('Adress')).toHaveAccessibleDescription(
			/Adressen måste börja med https:\/\/\.$/
		);
		await adding.getByLabel('Adress').fill(receiver.url);
		await adding.getByRole('button', { name: 'Lägg till destination' }).click();

		const shown = page.getByRole('dialog', { name: 'Lager är tillagd' });
		await expect(shown).toContainText('Ge mottagaren den här hemligheten');
		await expect(page).toBeAccessible();
		await shown.getByRole('button', { name: 'Klar' }).click();
		await card(page, 'Lager')
			.getByRole('button', { name: 'Skicka en testleverans till Lager' })
			.click();
		await expect(card(page, 'Lager').getByRole('status')).toHaveText(
			/^Mottagaren tog emot testleveransen, med statusen 204, på \d+ ms\.$/
		);
		await expect(
			card(page, 'Lager').getByRole('button', { name: 'Visa hemligheten för Lager' })
		).toBeVisible();
		await expect(
			card(page, 'Lager').getByRole('button', { name: 'Gör en ny hemlighet för Lager' })
		).toBeVisible();
		await expect(page).toBeAccessible();
	});
});

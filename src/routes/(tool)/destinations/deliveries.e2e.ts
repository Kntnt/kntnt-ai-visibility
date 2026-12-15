import type { Page } from '@playwright/test';
import { daysBefore } from '#lib/days.ts';
import { dayIn } from '#lib/server/clock.ts';
import { addDestination, card, keySecret, putBack, shownOf } from '#test/browser/destinations.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { deliver } from '#test/browser/worker.ts';
import type { Receiver } from '#test/receiver.ts';

// The deliveries, as Destinations shows them, with the administrator of
// Example Ltd, in London, signed in and a key secret set, as
// `destinations.ts` describes. The worker runs in the test's process when the
// test lets it deliver, by the real clock, to the fake receiver that the test
// asks for, on the machine's own loopback address, which the tests' apps and
// workers allow. Each test starts with no destination.
test.use({ template: 'destinations', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The day that many days before today in London, as `YYYY-MM-DD`. */
const daysAgo = (days: number) => daysBefore(dayIn('Europe/London', new Date()), days);

/** A day, as `YYYY-MM-DD`, written as the page writes a date in the language. */
const written = (day: string, tag = 'en-GB') =>
	new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeZone: 'UTC' }).format(
		new Date(`${day}T00:00:00Z`)
	);

/**
 * Adds a destination at the receiver, in English, from the day of its choice,
 * closes the dialog that shows its secret, and gives the secret.
 */
async function connected(
	page: Page,
	receiver: Receiver,
	{ name, firstDay }: { name: string; firstDay: string }
): Promise<string> {
	await page.goto('/destinations', { waitUntil: 'networkidle' });
	await addDestination(page, {
		name,
		address: `${receiver.url}/deliveries`,
		firstDay: 'A day of my choice',
		day: firstDay
	});
	const shown = page.getByRole('dialog', { name: `${name} is added` });
	const secret = (await shown.getByTestId('secret').textContent())!.trim();
	await shown.getByRole('button', { name: 'Done' }).click();
	return secret;
}

test('a destination gets each complete day from its first day, and shows how far it has got', async ({
	page,
	app,
	receiver
}) => {
	const secret = await connected(page, receiver, { name: 'Warehouse', firstDay: daysAgo(3) });

	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'Last day delivered': 'None yet',
		'Days waiting': '3',
		'Last delivered': 'Never'
	});

	await deliver(app, keySecret);
	await page.reload({ waitUntil: 'networkidle' });

	const deliveries = receiver.deliveries(secret).map(({ body }) => body);
	expect(deliveries).toMatchObject(
		[daysAgo(3), daysAgo(2), daysAgo(1)].map((day) => ({
			version: 1,
			kind: 'day',
			organisation: { slug: 'example', name: 'Example Ltd', timeZone: 'Europe/London' },
			day,
			dailyCounts: [],
			answers: []
		}))
	);
	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'Last day delivered': written(daysAgo(1)),
		'Days waiting': '0',
		'Last delivered': expect.stringContaining(written(daysAgo(0)))
	});
	await expect(page).toBeAccessible();
});

test('a destination whose first day is today has nothing delivered and nothing waiting yet', async ({
	page,
	app,
	receiver
}) => {
	await connected(page, receiver, { name: 'Warehouse', firstDay: daysAgo(0) });

	await deliver(app, keySecret);
	await page.reload({ waitUntil: 'networkidle' });

	expect(receiver.received).toEqual([]);
	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'Last day delivered': 'None yet',
		'Days waiting': '0',
		'Last delivered': 'Never'
	});
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('a destination shows how far it has got in Swedish', async ({ page, app, receiver }) => {
		await page.goto('/destinations', { waitUntil: 'networkidle' });
		await page.getByRole('button', { name: 'Lägg till destination' }).click();
		const adding = page.getByRole('dialog', { name: 'Lägg till destination' });
		await adding.getByLabel('Namn').fill('Lager');
		await adding.getByLabel('Adress').fill(`${receiver.url}/deliveries`);
		await adding.getByRole('radio', { name: 'En dag som jag väljer' }).click();
		await adding.getByRole('textbox', { name: 'Dagen' }).fill(daysAgo(2));
		await adding.getByRole('button', { name: 'Lägg till destination' }).click();
		await page
			.getByRole('dialog', { name: 'Lager är tillagd' })
			.getByRole('button', { name: 'Klar' })
			.click();

		expect(await shownOf(card(page, 'Lager'))).toMatchObject({
			'Senast levererade dag': 'Ingen än',
			'Dagar som väntar': '2',
			'Senaste leverans': 'Aldrig'
		});

		await deliver(app, keySecret);
		await page.reload({ waitUntil: 'networkidle' });

		expect(await shownOf(card(page, 'Lager'))).toMatchObject({
			'Senast levererade dag': written(daysAgo(1), 'sv-SE'),
			'Dagar som väntar': '0',
			'Senaste leverans': expect.stringContaining(written(daysAgo(0), 'sv-SE'))
		});
	});
});

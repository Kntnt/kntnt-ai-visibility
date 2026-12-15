import { daysBefore } from '#lib/days.ts';
import {
	card,
	connected,
	daysAgo,
	firstAnswerDay,
	keySecret,
	putBack,
	shownOf,
	written
} from '#test/browser/destinations.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { deliver } from '#test/browser/worker.ts';

// The deliveries, as Destinations shows them, with the administrator of
// Example Ltd, in London, signed in and a key secret set, as
// `destinations.ts` describes. The worker runs in the test's process when the
// test lets it deliver, by the real clock, to the fake receiver that the test
// asks for, on the machine's own loopback address, which the tests' apps and
// workers allow. Each test starts with no destination.
test.use({ template: 'destinations', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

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

test('a destination switched off gets nothing, and switched on goes on where it stopped', async ({
	page,
	app,
	receiver
}) => {
	const secret = await connected(page, receiver, { name: 'Warehouse', firstDay: daysAgo(2) });
	const toggle = card(page, 'Warehouse').getByRole('switch', { name: 'Switched on: Warehouse' });

	await toggle.click();
	await expect(toggle).not.toBeChecked();
	await deliver(app, keySecret);
	expect(receiver.received).toEqual([]);

	await toggle.click();
	await expect(toggle).toBeChecked();
	await deliver(app, keySecret);
	await page.reload({ waitUntil: 'networkidle' });

	const delivered = receiver.deliveries(secret).map(({ body }) => body);
	expect(delivered).toMatchObject([daysAgo(2), daysAgo(1)].map((day) => ({ kind: 'day', day })));
	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'Last day delivered': written(daysAgo(1)),
		'Days waiting': '0'
	});
});

test('everything is sent again from a day chosen in a dialog, as again where it was delivered before and as day where not', async ({
	page,
	app,
	receiver
}) => {
	const secret = await connected(page, receiver, { name: 'Warehouse', firstDay: daysAgo(2) });
	await deliver(app, keySecret);
	await page.reload({ waitUntil: 'networkidle' });

	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Send everything again from a day to Warehouse' })
		.click();
	const dialog = page.getByRole('dialog', { name: 'Send everything again to Warehouse' });
	const day = dialog.getByLabel('From the day');
	await expect(day).toHaveValue(daysAgo(2));
	await expect(day).toHaveAccessibleDescription(
		`No earlier than ${written(firstAnswerDay)}, the first day with an answer, and no later than ${written(daysAgo(0))}, the next day to deliver.`
	);
	await expect(page).toBeAccessible();

	await day.fill('2026-03-01');
	await dialog.getByRole('button', { name: 'Send again' }).click();
	await expect(day).toHaveAccessibleDescription(
		/Choose a day no earlier than 2 Mar 2026, the first day with an answer\.$/
	);
	await day.fill(daysBefore(daysAgo(0), -1));
	await dialog.getByRole('button', { name: 'Send again' }).click();
	await expect(day).toHaveAccessibleDescription(
		new RegExp(`Choose a day no later than ${written(daysAgo(0))}, the next day to deliver\\.$`)
	);
	await expect(page).toBeAccessible();

	await day.fill(daysAgo(4));
	await dialog.getByRole('button', { name: 'Send again' }).click();
	await expect(dialog).toBeHidden();
	await expect(page.getByRole('region', { name: /^Notifications/ })).toContainText(
		`Warehouse gets everything again from ${written(daysAgo(4))}.`
	);
	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'Last day delivered': 'None yet',
		'Days waiting': '4'
	});
	await expect(card(page, 'Warehouse')).toContainText(/Changed .+ by Ada Lovelace/);

	await deliver(app, keySecret);
	await page.reload({ waitUntil: 'networkidle' });

	const delivered = receiver.deliveries(secret).map(({ id, body }) => {
		const { kind, day } = body as { kind: string; day: string };
		return { id, delivered: `${kind} ${day}` };
	});
	expect(delivered.map(({ delivered }) => delivered)).toEqual([
		`day ${daysAgo(2)}`,
		`day ${daysAgo(1)}`,
		`day ${daysAgo(4)}`,
		`day ${daysAgo(3)}`,
		`again ${daysAgo(2)}`,
		`again ${daysAgo(1)}`
	]);
	expect(new Set(delivered.map(({ id }) => id)).size).toBe(6);
	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'First day': written(daysAgo(2)),
		'Last day delivered': written(daysAgo(1)),
		'Days waiting': '0'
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

		await card(page, 'Lager')
			.getByRole('button', { name: 'Skicka allt igen från en dag till Lager' })
			.click();
		const dialog = page.getByRole('dialog', { name: 'Skicka allt igen till Lager' });
		await expect(dialog).toContainText('Varje fullständig dag från dagen som du väljer');
		await dialog.getByLabel('Från dagen').fill(daysAgo(1));
		await dialog.getByRole('button', { name: 'Skicka igen' }).click();
		await expect(page.getByRole('region', { name: /^(Notifications|Aviseringar)/ })).toContainText(
			`Lager får allt igen från ${written(daysAgo(1), 'sv-SE')}.`
		);
		expect((await shownOf(card(page, 'Lager')))['Dagar som väntar']).toBe('1');
	});
});

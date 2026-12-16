import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { addDestination as storeDestination } from '#lib/server/destinations.ts';
import {
	card,
	connected,
	daysAgo,
	keySecret,
	organisationId,
	putBack,
	shownOf,
	written
} from '#test/browser/destinations.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import type { App } from '#test/browser/test.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';
import { deliver } from '#test/browser/worker.ts';
import type { Receiver } from '#test/receiver.ts';

// A destination whose receiver fails, as Destinations shows it, and the
// warning that every page shows every user once it has failed for an hour,
// with Example Ltd, in London, and a key secret set, as `destinations.ts`
// describes. The worker runs in the test's process when the test lets it
// deliver, by the real clock or at a time some hours ago, to the fake
// receiver that the test asks for. Each test starts with no destination.
test.use({ template: 'destinations', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The moment that many hours ago. */
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);

/** A moment, written as the page writes one in London's time, in the language. */
const timeWritten = (moment: Date, tag = 'en-GB') =>
	new Intl.DateTimeFormat(tag, {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZone: 'Europe/London'
	}).format(moment);

/** The warning about the destination of the name, in English. */
const warning = (page: Page, name: string) =>
	page.getByRole('alert').filter({ hasText: `The deliveries to ${name} are failing` });

/**
 * Connects a destination of the name, as someone has in Destinations, at the
 * receiver, from two days ago, and lets the worker deliver to it at the time
 * given, while the receiver answers as given.
 */
async function failing(
	app: App,
	receiver: Receiver,
	{ name = 'Warehouse', since }: { name?: string; since: Date }
): Promise<void> {
	await storeDestination(app.database.db, {
		organisationId: await organisationId(app.database.db),
		by: { id: 'someone', name: 'Ada Lovelace' },
		at: since,
		values: { name, address: `${receiver.url}/deliveries`, getsAnswers: true, getsRevisions: true },
		firstDay: daysAgo(2),
		keySecret
	});
	await deliver(app, keySecret, since);
}

test('a destination whose receiver refuses shows since when, and the status, never what the receiver answered, and no warning within the hour', async ({
	page,
	app,
	receiver
}) => {
	await connected(page, receiver, { name: 'Warehouse', firstDay: daysAgo(2) });
	receiver.answerWith({ status: 500, body: 'Behind the address: a stack trace' });

	await deliver(app, keySecret);
	await page.reload({ waitUntil: 'networkidle' });

	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'Last day delivered': 'None yet',
		'Days waiting': '2',
		'Failing since': expect.stringContaining(written(daysAgo(0))),
		'Latest error':
			'The receiver answered with the status 500, and only a status of 2xx takes a delivery.'
	});
	await expect(card(page, 'Warehouse').getByText('Failing', { exact: true })).toBeVisible();
	await expect(page.locator('body')).not.toContainText('stack trace');
	await expect(page.getByRole('alert')).toHaveCount(0);
	await expect(page).toBeAccessible();
});

test('a destination that has failed for an hour is warned of on every page, with a link to Destinations, until it works again, and the warning isn’t printed', async ({
	page,
	app,
	receiver
}) => {
	const since = hoursAgo(2);
	receiver.answerWith('hang up');
	await failing(app, receiver, { since });

	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(warning(page, 'Warehouse')).toHaveText(
		[
			'The deliveries to Warehouse are failing',
			`They have failed since ${timeWritten(since)}. The data is waiting, and nothing is lost: each day is delivered once the receiver works again.`,
			'See why in Destinations'
		].join(' ')
	);
	await expect(page).toBeAccessible();
	for (const path of ['/settings', '/status', '/destinations', '/nowhere']) {
		await page.goto(path);
		await expect(warning(page, 'Warehouse'), path).toBeVisible();
	}

	await page.goto('/', { waitUntil: 'networkidle' });
	await warning(page, 'Warehouse').getByRole('link', { name: 'See why in Destinations' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinations');
	expect(await shownOf(card(page, 'Warehouse'))).toMatchObject({
		'Failing since': timeWritten(since),
		'Latest error': 'The delivery couldn’t be sent: ECONNRESET.'
	});

	await page.emulateMedia({ media: 'print' });
	await expect(warning(page, 'Warehouse')).toBeHidden();
	await page.emulateMedia({ media: 'screen' });

	receiver.answerWith({ status: 204 });
	await deliver(app, keySecret);
	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(page.getByRole('alert')).toHaveCount(0);
	await page.goto('/destinations');
	const shown = await shownOf(card(page, 'Warehouse'));
	expect(shown).toMatchObject({ 'Last day delivered': written(daysAgo(1)), 'Days waiting': '0' });
	expect(shown).not.toHaveProperty('Failing since');
	expect(shown).not.toHaveProperty('Latest error');
});

test('the warning goes as the user goes from page to page, once the destination works again', async ({
	page,
	app,
	receiver
}) => {
	receiver.answerWith({ status: 503 });
	await failing(app, receiver, { since: hoursAgo(1) });
	await page.goto('/', { waitUntil: 'networkidle' });
	await expect(warning(page, 'Warehouse')).toBeVisible();

	receiver.answerWith({ status: 204 });
	await deliver(app, keySecret);
	await page.getByRole('banner').getByRole('link', { name: 'Destinations' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinations');
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('where the warning can’t be read, the page shows without it, and the failure is logged', async ({
	page,
	app,
	receiver
}) => {
	receiver.answerWith({ status: 503 });
	await failing(app, receiver, { since: hoursAgo(3) });
	await page.goto('/status');
	await expect(warning(page, 'Warehouse')).toBeVisible();

	const { db } = app.database;
	await db.execute(sql`alter table destination rename to destination_elsewhere`);
	try {
		const response = await page.goto('/status');

		expect(response?.status()).toBe(200);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
		await expect(page.getByRole('alert')).toHaveCount(0);
		await expect
			.poll(() => app.logged())
			.toContain(
				'error app: The warning about failing destinations could not be read: relation "destination" does not exist'
			);
	} finally {
		await db.execute(sql`alter table destination_elsewhere rename to destination`);
	}
});

test.describe('every role', () => {
	test.use({ storageState: { cookies: [], origins: [] } });
	const password = 'a password long enough';

	for (const { role, name, link } of [
		{ role: 'observer', name: 'Alan Turing', link: 0 },
		{ role: 'integrator', name: 'Grace Hopper', link: 1 }
	] as const) {
		test(`an ${role} sees the warning${link ? ', with a link to Destinations' : ', without a link to a page refused to them'}`, async ({
			page,
			app,
			receiver
		}) => {
			receiver.answerWith({ status: 500 });
			await failing(app, receiver, { since: hoursAgo(3) });
			const user = await addTestUser(app, { name, role, password });
			await signIn(page, user.email, password);

			await expect(warning(page, 'Warehouse')).toContainText(
				'The data is waiting, and nothing is lost'
			);
			await expect(warning(page, 'Warehouse').getByRole('link')).toHaveCount(link);
			await page.goto('/nowhere');
			await expect(warning(page, 'Warehouse')).toBeVisible();
			await expect(page).toBeAccessible();
		});
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the warning and the failing destination speak Swedish', async ({ page, app, receiver }) => {
		const since = hoursAgo(2);
		receiver.answerWith({ status: 500 });
		await failing(app, receiver, { name: 'Lager', since });

		await page.goto('/', { waitUntil: 'networkidle' });
		const warned = page
			.getByRole('alert')
			.filter({ hasText: 'Leveranserna till Lager misslyckas' });
		await expect(warned).toContainText(
			`De har misslyckats sedan ${timeWritten(since, 'sv-SE')}. Uppgifterna väntar, och ingenting går förlorat`
		);
		await expect(page).toBeAccessible();
		await warned.getByRole('link', { name: 'Se varför i Destinationer' }).click();

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinationer');
		expect(await shownOf(card(page, 'Lager'))).toMatchObject({
			'Misslyckas sedan': timeWritten(since, 'sv-SE'),
			'Senaste fel':
				'Mottagaren svarade med statusen 500, och bara en status 2xx tar emot en leverans.'
		});
		await expect(card(page, 'Lager').getByText('Misslyckas', { exact: true })).toBeVisible();
		await expect(page).toBeAccessible();
	});
});

import type { Locator, Page, Route } from '@playwright/test';
import { eq, sql } from 'drizzle-orm';
import { destination } from '#lib/server/db/schema.ts';
import { addDestination as storeDestination } from '#lib/server/destinations.ts';
import {
	card,
	fillDestination,
	firstAnswerDay,
	keySecret,
	organisationId,
	putBack,
	shownOf,
	storedDestinations
} from '#test/browser/destinations.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import type { App } from '#test/browser/test.ts';
import type { Receiver } from '#test/receiver.ts';
import { openSecret, sealSecret } from '../../../worker/destinations/secret.ts';

// Destinations' actions when they fail, with the administrator of Example
// Ltd, in London, signed in, a key secret set and a few answers, the first
// on `firstAnswerDay`, which `destinations.ts` describes. A test cuts the
// network, loses the answer of a request that reached the tool, or makes the
// database refuse a change, as a fault inside the tool would, and each action
// says what happened where the user is. Each test starts with no destination.
test.use({ template: 'destinations', keySecret });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** The region of the page that holds its toasts. */
const toasts = (page: Page) => page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });

/** The toast that says the text given, among those the page shows. */
const toastSaying = (page: Page, text: string) =>
	toasts(page).getByRole('listitem').filter({ hasText: text });

/**
 * Connects a destination of the name at the receiver, as someone has in
 * Destinations, from the first day with an answer unless another is given,
 * and gives its id and its secret.
 */
async function stored(
	app: App,
	receiver: Receiver,
	name: string,
	firstDay = firstAnswerDay
): Promise<{ id: string; secret: string }> {
	const added = await storeDestination(app.database.db, {
		organisationId: await organisationId(app.database.db),
		by: { id: 'someone', name: 'Ada Lovelace' },
		at: new Date(),
		values: { name, address: `${receiver.url}/deliveries`, getsAnswers: true, getsRevisions: true },
		firstDay,
		keySecret
	});
	if (added.status !== 'added') throw new Error(`${name} is in use.`);
	return { id: added.id, secret: added.secret };
}

/** Opens Destinations, once it has hydrated. */
async function openDestinations(page: Page): Promise<void> {
	await page.goto('/destinations', { waitUntil: 'networkidle' });
}

/** Cuts the network while `run` runs, then mends it. */
async function offline(page: Page, run: () => Promise<void>): Promise<void> {
	await page.context().setOffline(true);
	try {
		await run();
	} finally {
		await page.context().setOffline(false);
	}
}

/**
 * Lets the next request to the action reach the tool, and loses its answer,
 * as a network that fails on the way back would.
 */
async function loseAnswer(page: Page, action: string): Promise<void> {
	await page.route(
		(url) => url.search === `?/${action}`,
		async (route) => {
			await route.fetch();
			await route.abort('connectionreset');
		},
		{ times: 1 }
	);
}

/**
 * Makes the database refuse every change of the kind to a destination while
 * `run` runs, as a fault inside the tool would.
 */
async function faulty(
	app: App,
	change: 'insert' | 'update' | 'delete',
	run: () => Promise<void>
): Promise<void> {
	const { db } = app.database;
	await db.execute(
		sql.raw(`create function refuse_destination() returns trigger language plpgsql
			as $$ begin raise exception 'a fault inside the tool'; end $$;
			create trigger refuse_destination before ${change} on destination
			for each row execute function refuse_destination()`)
	);
	try {
		await run();
	} finally {
		await db.execute(
			sql`drop trigger refuse_destination on destination; drop function refuse_destination()`
		);
	}
}

/** The reference that a message gives, such as `7F3A9C2D`. */
async function referenceIn(message: Locator): Promise<string> {
	const found = /Reference: ([0-9A-F]{8})/.exec((await message.textContent()) ?? '');
	if (!found) throw new Error('The message gives no reference.');
	return found[1];
}

const unexpected =
	'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server.';
const reloaded = 'The tool did not answer, so the page is loaded again.';
const gone = 'The destination is gone, since someone else has removed it.';

const noAnswerToTest =
	'The tool did not answer, so it can’t tell whether the test delivery was sent. Check the connection, and try again.';

test('a test delivery that can’t be sent, as when the network is cut, says so in the card and in the dialog', async ({
	page,
	app,
	receiver
}) => {
	await stored(app, receiver, 'Warehouse');
	await openDestinations(page);
	const sendTest = card(page, 'Warehouse').getByRole('button', {
		name: 'Send a test delivery to Warehouse'
	});

	await offline(page, async () => {
		await sendTest.click();

		await expect(card(page, 'Warehouse').getByRole('status')).toHaveText(noAnswerToTest);
		await expect(sendTest).toHaveText('Send a test delivery');
		await expect(sendTest).toBeEnabled();
		await expect(page).toBeAccessible();

		await card(page, 'Warehouse').getByRole('button', { name: 'Change Warehouse' }).click();
		const dialog = page.getByRole('dialog', { name: 'Change Warehouse' });
		await dialog.getByRole('button', { name: 'Send a test delivery' }).click();

		await expect(dialog.getByRole('status')).toHaveText(noAnswerToTest);
		await expect(dialog.getByRole('button', { name: 'Send a test delivery' })).toBeEnabled();
		await expect(page).toBeAccessible();
	});
	expect(receiver.received).toEqual([]);
});

test('a test delivery that the tool doesn’t answer within 45 seconds says that it can’t tell whether it was sent', async ({
	page,
	app,
	receiver
}) => {
	await stored(app, receiver, 'Warehouse');
	await page.clock.install();
	await openDestinations(page);
	// The tool never answers.
	await page.route(
		(url) => url.search === '?/test',
		() => {}
	);
	const sendTest = card(page, 'Warehouse').getByRole('button', {
		name: 'Send a test delivery to Warehouse'
	});

	await sendTest.click();
	await expect(sendTest).toHaveText('Sending…');
	await page.clock.runFor(44_000);
	await expect(sendTest).toHaveText('Sending…');
	await page.clock.runFor(1_000);

	await expect(card(page, 'Warehouse').getByRole('status')).toHaveText(noAnswerToTest);
	await expect(sendTest).toHaveText('Send a test delivery');
	await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('Show the secret says when it fails: with no answer, and refused for the key secret, which is for whoever runs the server', async ({
	page,
	app,
	receiver
}) => {
	const { id } = await stored(app, receiver, 'Warehouse');
	await openDestinations(page);
	const show = card(page, 'Warehouse').getByRole('button', {
		name: 'Show the secret of Warehouse'
	});

	await offline(page, async () => {
		await show.click();

		await expect(toastSaying(page, 'The secret of Warehouse could not be shown.')).toContainText(
			'The tool did not answer. Check the connection, and try again.'
		);
	});
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// The key secret has changed since the secret was stored, which the page doesn't show yet.
	await app.database.db
		.update(destination)
		.set({ sealedSecret: sealSecret('the key secret before it was changed', id, 'whsec_old') });
	await show.click();

	await expect(
		toastSaying(page, 'The secret of Warehouse could not be shown.').filter({
			hasText: 'key secret'
		})
	).toContainText(
		'The secret can’t be read, since the key secret has changed. Whoever runs the server can put back the key secret it was stored with, or you can make a new secret and give it to the receiver.'
	);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(show).toBeDisabled();
	expect((await shownOf(card(page, 'Warehouse'))).Secret).toBe(
		'The secret can’t be read, since the key secret has changed, so nothing can be delivered. Make a new secret, and give it to the receiver.'
	);
	await expect(page).toBeAccessible();
});

test('a new secret whose answer is lost says that the tool can’t tell whether one was made, and Show the secret then shows the one in force', async ({
	page,
	app,
	receiver
}) => {
	const { id, secret: old } = await stored(app, receiver, 'Warehouse');
	await openDestinations(page);

	await loseAnswer(page, 'newSecret');
	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Make a new secret for Warehouse' })
		.click();
	await page
		.getByRole('dialog', { name: 'Make a new secret for Warehouse?' })
		.getByRole('button', { name: 'Make a new secret' })
		.click();

	await expect(
		toastSaying(
			page,
			'The tool did not answer, so it can’t tell whether a new secret was made for Warehouse.'
		)
	).toContainText('Show the secret to see which is in force.');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toBeAccessible();

	await card(page, 'Warehouse')
		.getByRole('button', { name: 'Show the secret of Warehouse' })
		.click();
	const shown = page.getByRole('dialog', { name: 'The secret of Warehouse' }).getByTestId('secret');
	await expect(shown).toHaveText(/^whsec_/);
	const secret = (await shown.textContent())?.trim();
	expect(secret).not.toBe(old);
	const [{ sealedSecret }] = await storedDestinations(app.database.db);
	expect(openSecret(keySecret, id, sealedSecret)).toBe(secret);
});

test('removing says what happened: a fault in the tool, with its reference, and never that the destination is gone; an answer lost; and a destination gone', async ({
	page,
	app,
	receiver
}) => {
	const { db } = app.database;
	await stored(app, receiver, 'Warehouse');
	const { id: archive } = await stored(app, receiver, 'Archive');
	await openDestinations(page);
	const remove = async (name: string) => {
		await card(page, name)
			.getByRole('button', { name: `Remove ${name}` })
			.click();
		await page
			.getByRole('dialog', { name: `Remove ${name}?` })
			.getByRole('button', { name: 'Remove' })
			.click();
	};

	await faulty(app, 'delete', async () => {
		await remove('Warehouse');

		const failed = toastSaying(page, 'Warehouse could not be removed.');
		await expect(failed).toContainText(unexpected);
		const reference = await referenceIn(failed);
		await expect
			.poll(() => app.logged())
			.toContain(
				`error app [${reference}]: POST /(tool)/destinations?/remove, role administrator: a fault inside the tool`
			);
	});
	await expect(toasts(page)).not.toContainText(gone);
	await expect(card(page, 'Warehouse')).toBeVisible();
	await expect(page).toBeAccessible();

	await loseAnswer(page, 'remove');
	await remove('Warehouse');

	await expect(toastSaying(page, reloaded)).toContainText('Warehouse is removed.');
	await expect(card(page, 'Warehouse')).toHaveCount(0);

	await db.delete(destination).where(eq(destination.id, archive));
	await remove('Archive');

	await expect(toastSaying(page, gone)).toBeVisible();
	await expect(card(page, 'Archive')).toHaveCount(0);
	expect(await storedDestinations(db)).toEqual([]);
});

test('switching says what happened: a fault in the tool, with its reference, an answer lost, and a destination gone', async ({
	page,
	app,
	receiver
}) => {
	const { db } = app.database;
	await stored(app, receiver, 'Warehouse');
	const { id: archive } = await stored(app, receiver, 'Archive');
	await openDestinations(page);
	const toggle = card(page, 'Warehouse').getByRole('switch', { name: 'Switched on: Warehouse' });

	await faulty(app, 'update', async () => {
		await toggle.click();

		const failed = toastSaying(page, 'Warehouse could not be switched off.');
		await expect(failed).toContainText(unexpected);
		await expect(failed).toContainText(/Reference: [0-9A-F]{8}/);
		await expect(toggle).toBeChecked();
	});
	await expect(toasts(page)).not.toContainText(gone);
	expect(await storedDestinations(db)).toMatchObject([
		{ name: 'Archive', switchedOn: true },
		{ name: 'Warehouse', switchedOn: true }
	]);

	await loseAnswer(page, 'switch');
	await toggle.click();

	await expect(toastSaying(page, reloaded)).toContainText(
		'Warehouse is switched off, and gets nothing until it is switched on again.'
	);
	await expect(toggle).not.toBeChecked();
	await expect(card(page, 'Warehouse')).toContainText('Switched off');
	await expect(page).toBeAccessible();

	await db.delete(destination).where(eq(destination.id, archive));
	await card(page, 'Archive').getByRole('switch').click();

	await expect(toastSaying(page, gone)).toBeVisible();
	await expect(card(page, 'Archive')).toHaveCount(0);
});

test('sending everything again says what happened, and its dialog keeps the day typed where it fails', async ({
	page,
	app,
	receiver
}) => {
	const { db } = app.database;
	// From the day after the first answer, so that the day before can be chosen.
	const { id } = await stored(app, receiver, 'Warehouse', '2026-03-03');
	await openDestinations(page);
	const openDialog = async () => {
		await card(page, 'Warehouse')
			.getByRole('button', { name: 'Send everything again from a day to Warehouse' })
			.click();
		return page.getByRole('dialog', { name: 'Send everything again to Warehouse' });
	};

	let dialog = await openDialog();
	await expect(dialog.getByLabel('From the day')).toHaveValue('2026-03-03');
	await dialog.getByLabel('From the day').fill(firstAnswerDay);
	await faulty(app, 'update', async () => {
		await dialog.getByRole('button', { name: 'Send again' }).click();

		const failed = dialog.getByRole('alert');
		await expect(failed).toContainText('Everything could not be sent again to Warehouse.');
		await expect(failed).toContainText(unexpected);
		await expect(failed).toContainText(/Reference: [0-9A-F]{8}/);
	});
	await expect(dialog.getByLabel('From the day')).toHaveValue(firstAnswerDay);
	await expect(page).toBeAccessible();

	await loseAnswer(page, 'sendAgain');
	await dialog.getByRole('button', { name: 'Send again' }).click();

	await expect(toastSaying(page, reloaded)).toContainText(
		'Warehouse gets everything again from 2 Mar 2026.'
	);
	await expect(dialog).toBeHidden();
	expect(await storedDestinations(db)).toMatchObject([{ nextDay: firstAnswerDay }]);

	dialog = await openDialog();
	await db.delete(destination).where(eq(destination.id, id));
	await dialog.getByRole('button', { name: 'Send again' }).click();

	await expect(toastSaying(page, gone)).toBeVisible();
	await expect(dialog).toBeHidden();
	await expect(card(page, 'Warehouse')).toHaveCount(0);
});

/** What is typed in the dialog that adds a destination, in the tests of its failures. */
const typed = {
	name: 'Warehouse',
	firstDay: 'A day of my choice',
	day: '2026-06-15',
	answers: false,
	revisions: 'Keep what was delivered'
};

/** Expects the dialog that adds a destination to hold what was typed, at the address. */
async function expectTyped(dialog: Locator, address: string): Promise<void> {
	await expect(dialog.getByLabel('Name')).toHaveValue(typed.name);
	await expect(dialog.getByLabel('Address')).toHaveValue(address);
	await expect(dialog.getByRole('radio', { name: typed.firstDay })).toBeChecked();
	await expect(dialog.getByLabel('The day')).toHaveValue(typed.day);
	await expect(dialog.getByRole('checkbox', { name: 'Deliver the answers' })).not.toBeChecked();
	await expect(dialog.getByRole('radio', { name: typed.revisions })).toBeChecked();
}

test('a dialog whose save fails keeps what was typed, and says why: no answer where the network is cut, and a fault in the tool, with its reference', async ({
	page,
	app,
	receiver
}) => {
	const address = `${receiver.url}/deliveries`;
	await openDestinations(page);
	await page.getByRole('button', { name: 'Add destination' }).click();
	const adding = page.getByRole('dialog', { name: 'Add destination' });
	await fillDestination(adding, { ...typed, address });

	await offline(page, async () => {
		await adding.getByRole('button', { name: 'Add destination' }).click();

		await expect(adding.getByRole('alert')).toHaveText(
			/^The destination could not be added\.\s*The tool did not answer\. Check the connection, and try again\.$/
		);
	});
	await expectTyped(adding, address);
	await expect(page).toBeAccessible();

	await faulty(app, 'insert', async () => {
		await adding.getByRole('button', { name: 'Add destination' }).click();

		await expect(adding.getByRole('alert')).toContainText(unexpected);
		await expect(adding.getByRole('alert')).toContainText(/Reference: [0-9A-F]{8}/);
	});
	await expectTyped(adding, address);
	expect(await storedDestinations(app.database.db)).toEqual([]);

	await adding.getByRole('button', { name: 'Add destination' }).click();

	await expect(page.getByRole('dialog', { name: 'Warehouse is added' })).toBeVisible();
	expect(await storedDestinations(app.database.db)).toMatchObject([
		{ name: 'Warehouse', firstDay: '2026-06-15', getsAnswers: false, getsRevisions: false }
	]);
});

test('a change that fails in the tool keeps what was typed, and says why, with its reference', async ({
	page,
	app,
	receiver
}) => {
	await stored(app, receiver, 'Warehouse');
	await openDestinations(page);
	await card(page, 'Warehouse').getByRole('button', { name: 'Change Warehouse' }).click();
	const changing = page.getByRole('dialog', { name: 'Change Warehouse' });
	await fillDestination(changing, {
		name: 'Store',
		address: `${receiver.url}/moved`,
		answers: false
	});

	await faulty(app, 'update', async () => {
		await changing.getByRole('button', { name: 'Save' }).click();

		const failed = changing.getByRole('alert');
		await expect(failed).toContainText('The destination could not be saved.');
		await expect(failed).toContainText(unexpected);
		const reference = await referenceIn(failed);
		await expect
			.poll(() => app.logged())
			.toContain(
				`error app [${reference}]: POST /(tool)/destinations?/change, role administrator: a fault inside the tool`
			);
	});

	await expect(changing.getByLabel('Name')).toHaveValue('Store');
	await expect(changing.getByLabel('Address')).toHaveValue(`${receiver.url}/moved`);
	await expect(changing.getByRole('checkbox', { name: 'Deliver the answers' })).not.toBeChecked();
	await expect(page).toBeAccessible();
	expect(await storedDestinations(app.database.db)).toMatchObject([
		{ name: 'Warehouse', getsAnswers: true }
	]);
});

test('a destination added or changed whose answer is lost closes its dialog once the page, loaded again, shows it saved', async ({
	page,
	receiver
}) => {
	await openDestinations(page);

	await loseAnswer(page, 'add');
	await page.getByRole('button', { name: 'Add destination' }).click();
	const adding = page.getByRole('dialog', { name: 'Add destination' });
	await fillDestination(adding, { name: 'Warehouse', address: receiver.url });
	await adding.getByRole('button', { name: 'Add destination' }).click();

	await expect(toastSaying(page, reloaded)).toContainText(
		'Warehouse is added. Show its secret, and give it to the receiver.'
	);
	await expect(adding).toBeHidden();
	await expect(card(page, 'Warehouse')).toBeVisible();

	await loseAnswer(page, 'change');
	await card(page, 'Warehouse').getByRole('button', { name: 'Change Warehouse' }).click();
	const changing = page.getByRole('dialog', { name: 'Change Warehouse' });
	await fillDestination(changing, { name: 'Store', revisions: 'Keep what was delivered' });
	await changing.getByRole('button', { name: 'Save' }).click();

	await expect(toastSaying(page, 'Store is saved.')).toContainText(reloaded);
	await expect(changing).toBeHidden();
	await expect(card(page, 'Store')).toContainText('Keep what was delivered');
});

/**
 * Makes every request that would load the page's data again fail, as a
 * network that fails just after an action had its answer would: the page's
 * own `update`, SvelteKit's data, and a check that the page can be reached.
 * Gives what lets them through again.
 */
async function failReloads(page: Page): Promise<() => Promise<void>> {
	const reload = (url: URL) => url.search === '?/update' || url.pathname.endsWith('/__data.json');
	const abort = (route: Route) =>
		reload(new URL(route.request().url())) || route.request().method() === 'HEAD'
			? route.abort('connectionfailed')
			: route.fallback();
	await page.route('**/*', abort);
	return () => page.unroute('**/*', abort);
}

test('an action that succeeds, after which the page can’t be loaded again, says what it did and keeps the page', async ({
	page,
	app,
	receiver
}) => {
	await stored(app, receiver, 'Warehouse');
	await stored(app, receiver, 'Archive');
	await stored(app, receiver, 'Store');
	await openDestinations(page);
	const letThrough = await failReloads(page);
	try {
		await card(page, 'Warehouse').getByRole('switch', { name: 'Switched on: Warehouse' }).click();
		await expect(
			toastSaying(
				page,
				'Warehouse is switched off, and gets nothing until it is switched on again.'
			)
		).toBeVisible();

		await card(page, 'Archive').getByRole('button', { name: 'Remove Archive' }).click();
		await page
			.getByRole('dialog', { name: 'Remove Archive?' })
			.getByRole('button', { name: 'Remove' })
			.click();
		await expect(toastSaying(page, 'Archive is removed.')).toBeVisible();

		await card(page, 'Store').getByRole('button', { name: 'Change Store' }).click();
		const changing = page.getByRole('dialog', { name: 'Change Store' });
		await fillDestination(changing, { name: 'Shop' });
		await changing.getByRole('button', { name: 'Save' }).click();
		await expect(toastSaying(page, 'Shop is saved.')).toBeVisible();
		await expect(changing).toBeHidden();

		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Destinations');
		await expect(card(page, 'Warehouse')).toBeVisible();
	} finally {
		await letThrough();
	}
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('what the actions say when they fail is in Swedish', async ({ page, app, receiver }) => {
		await stored(app, receiver, 'Lager');
		await openDestinations(page);

		await offline(page, async () => {
			await card(page, 'Lager')
				.getByRole('button', { name: 'Skicka en testleverans till Lager' })
				.click();
			await expect(card(page, 'Lager').getByRole('status')).toHaveText(
				'Verktyget svarade inte, så det går inte att veta om testleveransen skickades. Kontrollera anslutningen och försök igen.'
			);

			await card(page, 'Lager').getByRole('button', { name: 'Visa hemligheten för Lager' }).click();
			await expect(toastSaying(page, 'Hemligheten för Lager kunde inte visas.')).toContainText(
				'Verktyget svarade inte. Kontrollera anslutningen och försök igen.'
			);
		});

		await loseAnswer(page, 'newSecret');
		await card(page, 'Lager')
			.getByRole('button', { name: 'Gör en ny hemlighet för Lager' })
			.click();
		await page
			.getByRole('dialog', { name: 'Göra en ny hemlighet för Lager?' })
			.getByRole('button', { name: 'Gör en ny hemlighet' })
			.click();
		await expect(
			toastSaying(
				page,
				'Verktyget svarade inte, så det går inte att veta om en ny hemlighet gjordes för Lager.'
			)
		).toContainText('Visa hemligheten för att se vilken som gäller.');

		await loseAnswer(page, 'switch');
		await card(page, 'Lager').getByRole('switch').click();
		await expect(
			toastSaying(page, 'Verktyget svarade inte, så sidan har laddats igen.')
		).toContainText('Lager är avslagen och får ingenting förrän den slås på igen.');
		await expect(page).toBeAccessible();
	});
});

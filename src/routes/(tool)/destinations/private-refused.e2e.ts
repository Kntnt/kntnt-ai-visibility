import { organisation } from '#lib/server/db/schema.ts';
import {
	addDestination,
	card,
	keySecret,
	putBack,
	storedDestinations
} from '#test/browser/destinations.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { addDestination as storeDestination } from '#lib/server/destinations.ts';

// Destinations, as in `destinations.e2e.ts`, but with an app that refuses
// private destinations, as `.env` does unless it allows them: an address
// must be https and lead to the internet. The tests give only addresses
// whose host is an IP address, so that none asks the DNS.
test.use({ template: 'destinations', keySecret, allowPrivateDestinations: false });

test.beforeEach(async ({ app }) => putBack(app.database.db));

const help = 'The receiver’s https address, such as https://receiver.example.com/deliveries.';
const notHttps = 'The address must begin with https://.';
const isPrivate =
	'The address leads into the server’s own network, or to addresses kept for other uses, not to the internet.';

for (const { address, says } of [
	{ address: 'http://93.184.215.14/deliveries', says: notHttps },
	{ address: 'https://127.0.0.1/deliveries', says: isPrivate },
	{ address: 'https://10.1.2.3/', says: isPrivate },
	{ address: 'https://192.168.0.10:8443/', says: isPrivate },
	{ address: 'https://169.254.169.254/latest/meta-data/', says: isPrivate },
	{ address: 'https://[::1]/', says: isPrivate },
	{ address: 'https://[fd00::1]/', says: isPrivate }
]) {
	test(`${address} is refused, with an error at its field`, async ({ page, app }) => {
		await page.goto('/destinations', { waitUntil: 'networkidle' });

		const dialog = await addDestination(page, { name: 'Warehouse', address });

		await expect(dialog.getByLabel('Address')).toHaveAccessibleDescription(`${help} ${says}`);
		await expect(dialog.getByLabel('Address')).toHaveAttribute('aria-invalid', 'true');
		expect(await storedDestinations(app.database.db)).toEqual([]);
	});
}

test('a destination whose address no longer passes the check gets no test delivery', async ({
	page,
	app,
	receiver
}) => {
	const { db } = app.database;
	const [{ id: organisationId }] = await db.select({ id: organisation.id }).from(organisation);
	await storeDestination(db, {
		organisationId,
		by: { id: 'someone', name: 'Grace Hopper' },
		at: new Date(),
		values: { name: 'Inside', address: receiver.url, getsAnswers: true, getsRevisions: true },
		firstDay: '2026-03-02',
		keySecret
	});
	await page.goto('/destinations', { waitUntil: 'networkidle' });

	await card(page, 'Inside')
		.getByRole('button', { name: 'Send a test delivery to Inside' })
		.click();

	await expect(card(page, 'Inside').getByRole('status')).toHaveText(
		`The test delivery wasn’t sent: ${notHttps}`
	);
	expect(receiver.received).toEqual([]);
});

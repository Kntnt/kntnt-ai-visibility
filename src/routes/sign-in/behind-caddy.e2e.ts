import { isIP } from 'node:net';
import type { Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { session } from '#lib/server/db/schema.ts';
import { expect, newClientAddress, test } from '#test/browser/test.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, set up with one administrator, reached through
// Caddy, as in an installation. Every test in the file comes from the same
// address, which Caddy sees.
test.use({ template: 'administrator', behindCaddy: true, ignoreHTTPSErrors: true });

/** Fills in the sign-in form, sends it, and waits for the response. */
async function signIn(page: Page, password: string): Promise<void> {
	await page.getByLabel('Email').fill(administrator.email);
	await page.getByLabel('Password').fill(password);
	const responded = page.waitForResponse(
		(response) => response.request().method() === 'POST' && response.url().includes('/sign-in')
	);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await responded;
}

test('behind Caddy, the administrator signs in, with a secure cookie, from the address Caddy saw rather than one the browser claims', async ({
	page,
	context,
	app
}) => {
	const claimed = newClientAddress();
	await page.setExtraHTTPHeaders({ 'X-Forwarded-For': claimed });
	await page.goto('/sign-in');

	await signIn(page, administrator.password);

	await expect(page).toHaveURL(`${app.url}/`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Overview');
	const cookie = (await context.cookies()).find(({ name }) => name.endsWith('session_token'));
	expect(cookie).toMatchObject({ name: '__Secure-better-auth.session_token', secure: true });
	const token = decodeURIComponent(cookie!.value).split('.')[0];
	const [signedIn] = await app.database.db
		.select({ address: session.ipAddress })
		.from(session)
		.where(eq(session.token, token));
	expect(isIP(signedIn.address ?? '')).not.toBe(0);
	expect(signedIn.address).not.toBe(claimed);
});

test('behind Caddy, a client cannot choose the address its sign-ins count for by sending X-Forwarded-For', async ({
	page
}) => {
	await page.goto('/sign-in');

	// Each attempt claims another address. Were it taken, no address would
	// ever reach the limit of three in ten seconds; the earlier test's
	// sign-in may already count as one.
	const alert = page.getByRole('alert');
	for (let attempt = 1; attempt <= 4; attempt++) {
		await page.setExtraHTTPHeaders({ 'X-Forwarded-For': newClientAddress() });
		await signIn(page, 'not the password at all');
		if ((await alert.textContent())?.includes('Too many attempts')) break;
		await expect(alert).toHaveText('Wrong email or password.');
	}

	await expect(alert).toHaveText(
		'Too many attempts to sign in from here. Wait a moment and try again.'
	);
});

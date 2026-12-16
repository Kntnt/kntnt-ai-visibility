import type { Page } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { expect, test } from '#test/browser/signed-in.ts';
import type { App } from '#test/browser/test.ts';

// Downloads from the Overview's Download menu that fail, over the measurement
// that test/browser/measurement.ts describes, with the administrator signed
// in.
test.use({ template: 'measurement' });

/** The Overview of the first quarter of 2026, once the page has hydrated, so that its controls work. */
async function openTheQuarter(page: Page) {
	await page.goto('/?from=2026-01-01&to=2026-03-31', { waitUntil: 'networkidle' });
}

/** The item of the Download menu for the file in the format, such as `'Answers'` and `'CSV'`, once the menu is open. */
async function downloadItem(page: Page, file: string, format: string) {
	await page.getByRole('button', { name: 'Download' }).click();
	return page.getByRole('menu').getByRole('group', { name: file }).getByRole('menuitem', {
		name: format
	});
}

/**
 * The lines that the app has logged with a reference since it had logged so
 * many characters, each without its prefix, as `error app [7F3A9C2D]: `.
 */
function loggedWithReferences(app: App, since: number): string[] {
	const lines = app
		.logged()
		.slice(since)
		.matchAll(/^error app \[[0-9A-F]{8}\]: (.*)$/gm);
	return [...lines].map(([, line]) => line);
}

for (const format of ['CSV', 'JSON']) {
	test(`a ${format} download whose rows fail midway ends as a failed download in the browser, and the failure is logged with a reference`, async ({
		page,
		app
	}) => {
		await openTheQuarter(page);
		// The answers' hits are hidden once the download has begun: a transaction
		// renames their table, and holds it, so that reading the first page of
		// rows waits until it ends, by when the table has gone.
		let renamed = () => {};
		const hasRenamed = new Promise<void>((resolve) => (renamed = resolve));
		let end = () => {};
		const ended = new Promise<void>((resolve) => (end = resolve));
		const hiding = app.database.db.transaction(async (tx) => {
			await tx.execute(sql`alter table hit rename to hit_elsewhere`);
			renamed();
			await ended;
		});
		const since = app.logged().length;
		try {
			await hasRenamed;
			const item = await downloadItem(page, 'Answers', format);
			const [download] = await Promise.all([page.waitForEvent('download'), item.click()]);
			end();
			await hiding;

			expect(await download.failure()).not.toBeNull();
			await expect
				.poll(() => loggedWithReferences(app, since))
				.toContain('GET /(tool)/download, role administrator: relation "hit" does not exist');
		} finally {
			end();
			await hiding.catch(() => {});
			await app.database.db.execute(sql`alter table if exists hit_elsewhere rename to hit`);
		}
	});
}

/** The region of the page that holds its toasts. */
const toasts = (page: Page) => page.getByRole('region', { name: /^Notifications/ });

test('an Excel download that gets no answer says so, and that the file could not be downloaded', async ({
	page
}) => {
	await openTheQuarter(page);
	await page.route(/\/download\?.*format=xlsx/, (route) => route.abort('internetdisconnected'));
	let downloads = 0;
	page.on('download', () => downloads++);

	await (await downloadItem(page, 'Answers', 'Excel')).click();

	await expect(toasts(page)).toContainText('The file could not be downloaded.');
	await expect(toasts(page)).toContainText(
		'The tool did not answer. Check the connection, and try again.'
	);
	await expect(toasts(page)).not.toContainText('Making the Excel file…');
	expect(downloads).toBe(0);
});

test('an Excel download that fails in the tool says so, with a reference that stands in the log', async ({
	page,
	app
}) => {
	await openTheQuarter(page);
	await app.database.db.execute(sql`alter table hit rename to hit_elsewhere`);
	try {
		await (await downloadItem(page, 'Answers', 'Excel')).click();

		await expect(toasts(page)).toContainText('The file could not be downloaded.');
		const shown = page.getByText(/Reference: [0-9A-F]{8}/);
		await expect(shown).toBeVisible();
		await expect(toasts(page)).not.toContainText('Making the Excel file…');
		const reference = /Reference: ([0-9A-F]{8})/.exec((await shown.textContent())!)![1];
		await expect
			.poll(() => app.logged())
			.toContain(
				`error app [${reference}]: GET /(tool)/download, role administrator: relation "hit" does not exist`
			);
	} finally {
		await app.database.db.execute(sql`alter table hit_elsewhere rename to hit`);
	}
});

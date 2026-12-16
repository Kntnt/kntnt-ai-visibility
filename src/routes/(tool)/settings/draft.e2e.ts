import type { Locator, Page, Route } from '@playwright/test';
import { sql } from 'drizzle-orm';
import { changeRecord, organisation } from '#lib/server/db/schema.ts';
import type { TestDatabase } from '#test/database.ts';
import { answers, held, putBack } from '#test/browser/draft.ts';
import { showSection } from '#test/browser/settings.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { administrator } from '#test/browser/templates.ts';
import { addTestUser, signIn } from '#test/browser/users.ts';

// The example organisation, with its administrator signed in, and a few
// answers from Claude, which `draft.ts` describes. Each test starts from the
// settings as the template has them.
test.use({ template: 'settings-draft' });

test.beforeEach(async ({ app }) => putBack(app.database.db));

/** A section of Settings, by its heading, while it is shown, as Organisation is at first. */
function section(page: Page, name: string): Locator {
	return page.getByRole('region', { name, exact: true });
}

/** The bar that counts the changes not saved, with Review and save, and Discard. */
function bar(page: Page): Locator {
	return page.getByRole('region', { name: 'Changes not saved' });
}

/** The dialog of the review, which Review and save opens. */
function reviewDialog(page: Page): Locator {
	return page.getByRole('dialog', { name: 'Review and save' });
}

/** The items of a list in a part of the review, by its heading. */
function listed(review: Locator, part: string): Locator {
	return review.getByRole('region', { name: part, exact: true }).getByRole('listitem');
}

/** Opens Settings, once it has hydrated, so that its fields change the draft. */
async function openSettings(page: Page): Promise<void> {
	await page.goto('/settings', { waitUntil: 'networkidle' });
}

/** Changes the name, the endings and the schedule, as four changes. */
async function changeNameEndingsAndSchedule(page: Page): Promise<void> {
	const organisation = section(page, 'Organisation');
	await organisation.getByLabel('Name', { exact: true }).fill('Example Group');
	await organisation.getByLabel('Endings').fill('s, es');
	const schedule = await showSection(page, 'Schedule');
	await schedule.getByLabel('Times a week').selectOption('4');
	await schedule.getByLabel('Time of day').fill('07:30');
	await expect(bar(page)).toContainText('4 changes are not saved');
}

/** The change records of `changeNameEndingsAndSchedule`, in the order the review lists them. */
const records = [
	'Times a week changed from 2 to 4.',
	'Time of day changed from 06:00 to 07:30.',
	'Endings changed from "s" to "es" and "s".'
];

test('Organisation and Schedule show the settings, with the slug, which can’t be changed, and the calls a month', async ({
	page
}) => {
	await page.goto('/settings');

	const organisation = section(page, 'Organisation');
	await expect(organisation.getByLabel('Name', { exact: true })).toHaveValue(held.name);
	await expect(organisation.getByText('example', { exact: true })).toBeVisible();
	await expect(organisation.getByRole('textbox', { name: 'Slug' })).toHaveCount(0);
	await expect(organisation.getByLabel('Time zone')).toHaveValue(held.timeZone);
	await expect(organisation.getByLabel('Endings')).toHaveValue('s');
	await expect(organisation.getByLabel('Measurement start')).toHaveValue(held.measurementStart);

	const schedule = await showSection(page, 'Schedule');
	await expect(schedule.getByLabel('Times a week')).toHaveValue(String(held.timesAWeek));
	await expect(schedule.getByLabel('Time of day')).toHaveValue(held.timeOfDay);
	// 3 active questions × 2 providers switched on × 2 times a week × 52 ÷ 12.
	await expect(schedule).toContainText(
		'About 52 calls a month: 3 questions, 2 providers, 2 times a week'
	);

	await expect(bar(page)).toBeHidden();
	await expect(page).toBeAccessible();
});

test('a changed field is marked, the bar counts the changes, and a field changed back is no longer one', async ({
	page
}) => {
	await page.goto('/settings', { waitUntil: 'networkidle' });
	const organisation = section(page, 'Organisation');
	const name = organisation.getByLabel('Name', { exact: true });

	await name.fill('Example Group');
	await expect(name).toHaveAccessibleDescription('Changed');
	await expect(bar(page)).toContainText('1 change is not saved');

	const schedule = await showSection(page, 'Schedule');
	await schedule.getByLabel('Times a week').selectOption('4');
	await schedule.getByLabel('Time of day').fill('07:30');
	await expect(bar(page)).toContainText('3 changes are not saved');
	// The calls a month follow the draft.
	await expect(schedule).toContainText(
		'About 104 calls a month: 3 questions, 2 providers, 4 times a week'
	);
	await expect(page).toBeAccessible();

	await showSection(page, 'Organisation');
	await name.fill(held.name);
	await expect(name).not.toHaveAccessibleDescription(/Changed/);
	await expect(bar(page)).toContainText('2 changes are not saved');
	await showSection(page, 'Schedule');
	await schedule.getByLabel('Times a week').selectOption('2');
	await schedule.getByLabel('Time of day').fill('06:00');
	await expect(bar(page)).toBeHidden();
});

test('an administrator changes the name, the endings and the schedule, reviews them and saves them at once, and their change records appear in Status and on the Overview', async ({
	page,
	app
}) => {
	await openSettings(page);
	await changeNameEndingsAndSchedule(page);

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	await expect(listed(review, 'Changed without a change record')).toHaveText([
		'The organisation’s name, from "Example Ltd" to "Example Group"'
	]);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		'Recalculating the hits in 5 answers'
	]);
	// 3 active questions × 2 providers switched on × 4 times a week × 52 ÷ 12.
	await expect(review).toContainText('About 104 calls a month, instead of 52');
	await expect(page).toBeAccessible();

	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await expect(listed(review, 'The change records made')).toHaveText(records);
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(review).toBeHidden();
	await expect(bar(page)).toBeHidden();

	// Saved, as the page shows once it has loaded them again.
	await page.reload();
	await expect(page.getByRole('banner')).toContainText('Example Group');
	const organisation = await showSection(page, 'Organisation');
	await expect(organisation.getByLabel('Name', { exact: true })).toHaveValue('Example Group');
	await expect(organisation.getByLabel('Endings')).toHaveValue('es, s');
	const schedule = await showSection(page, 'Schedule');
	await expect(schedule.getByLabel('Times a week')).toHaveValue('4');
	await expect(schedule.getByLabel('Time of day')).toHaveValue('07:30');

	// Status lists them, newest first, of those made at once the last first, with who made them.
	await page.goto('/status');
	const rows = page
		.getByRole('region', { name: 'Change records', exact: true })
		.locator('tbody')
		.getByRole('row');
	for (const [i, record] of records.toReversed().entries()) {
		await expect(rows.nth(i)).toContainText(record);
		await expect(rows.nth(i)).toContainText('Ada Lovelace');
	}

	// The Overview lists a day's change records from the day after.
	await app.database.db
		.update(changeRecord)
		.set({ recordedAt: sql`${changeRecord.recordedAt} - interval '1 day'` })
		.where(sql`${changeRecord.madeBy}->>'by' = 'user'`);
	await page.goto('/');
	const card = page.locator('details', { hasText: 'change records in this period' });
	for (const record of records) await expect(card).toContainText(record);
});

test('changing the endings recalculates the hits once, and shows the answers with a hit of each tracked brand before and after', async ({
	page
}) => {
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Endings').fill('es');
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'What takes time or costs')).toHaveText([
		`Recalculating the hits in ${answers.length} answers`
	]);

	// While it saves, the dialog says what is happening, and can't be closed.
	let release = () => {};
	const released = new Promise<void>((resolve) => (release = resolve));
	await page.route(
		(url) => url.search === '?/save',
		async (route) => {
			await released;
			await route.continue();
		}
	);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review.getByRole('listitem')).toHaveText([
		'Saving the changes…',
		`Recalculating the hits in ${answers.length} answers…`
	]);
	await expect(review.getByRole('button', { name: 'Save' })).toBeDisabled();
	await page.keyboard.press('Escape');
	await expect(review).toBeVisible();
	release();

	// Counted from `answers`: two mentions were found only with the ending "s".
	const hits = review.getByRole('region', { name: 'The hits of 5 answers, worked out again' });
	const rows = hits.getByRole('table').locator('tbody').getByRole('row');
	await expect(rows).toHaveCount(3);
	await expect(rows.nth(0).getByRole('cell')).toHaveText(['2', '1', '1', '1']);
	await expect(rows.nth(0).getByRole('rowheader')).toHaveText('Example Ltd');
	await expect(rows.nth(1).getByRole('rowheader')).toHaveText('Sample & Co');
	await expect(rows.nth(1).getByRole('cell')).toHaveText(['1', '0', '0', '0']);
	await expect(rows.nth(2).getByRole('rowheader')).toHaveText('Demo Partners');
	await expect(rows.nth(2).getByRole('cell')).toHaveText(['1', '1', '0', '0']);
	await expect(listed(review, 'The change records made')).toHaveText([
		'Endings changed from "s" to "es".'
	]);
	await expect(page).toBeAccessible();
});

test('Discard asks first, and then throws the draft away', async ({ page }) => {
	await openSettings(page);
	const organisation = section(page, 'Organisation');
	const name = organisation.getByLabel('Name', { exact: true });
	const endings = organisation.getByLabel('Endings');
	await name.fill('Example Group');
	await endings.fill('es');

	await bar(page).getByRole('button', { name: 'Discard' }).click();
	const asking = page.getByRole('dialog', { name: 'Discard the changes?' });
	// The ending "s" removed and "es" added, each a change of its own.
	await expect(asking).toContainText('The 3 changes that are not saved are thrown away.');
	await expect(page).toBeAccessible();
	await asking.getByRole('button', { name: 'Keep them' }).click();
	await expect(asking).toBeHidden();
	await expect(name).toHaveValue('Example Group');
	await expect(bar(page)).toContainText('3 changes are not saved');

	await bar(page).getByRole('button', { name: 'Discard' }).click();
	await asking.getByRole('button', { name: 'Discard' }).click();
	await expect(bar(page)).toBeHidden();
	await expect(name).toHaveValue(held.name);
	await expect(name).not.toHaveAccessibleDescription(/Changed/);
	await expect(endings).toHaveValue('s');
});

test('leaving Settings with changes not saved asks first: by a link or back, in a dialog, and by reloading or closing the tab, in the browser’s own question', async ({
	page
}) => {
	await page.goto('/');
	await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click();
	await page.waitForLoadState('networkidle');
	const name = section(page, 'Organisation').getByLabel('Name', { exact: true });
	await name.fill('Example Group');

	const asking = page.getByRole('dialog', { name: 'Leave without saving?' });
	await page.getByRole('banner').getByRole('link', { name: 'Status' }).click();
	await expect(asking).toContainText('1 change is not saved, and is lost if you leave.');
	await expect(page).toBeAccessible();
	await asking.getByRole('button', { name: 'Stay' }).click();
	await expect(asking).toBeHidden();
	await expect(page).toHaveURL(/\/settings$/);
	await expect(name).toHaveValue('Example Group');

	// Settings' own tab keeps the page, and its draft, and loads nothing. Were
	// it to load the page's data, slowly, as from a busy server, SvelteKit would
	// ask nobody meanwhile, and back or closing the tab would lose the draft.
	await page.route(
		(url) => url.pathname.endsWith('/settings/__data.json'),
		async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 2_000));
			await route.continue();
		}
	);
	await page.getByRole('banner').getByRole('link', { name: 'Settings' }).click();
	await expect(bar(page)).toContainText('1 change is not saved');
	await expect(asking).toBeHidden();
	await expect(name).toHaveValue('Example Group');

	await page.goBack();
	await expect(asking).toBeVisible();
	await asking.getByRole('button', { name: 'Stay' }).click();
	await expect(page).toHaveURL(/\/settings$/);

	// The browser's own question, which the test answers by staying.
	const questions: string[] = [];
	page.on('dialog', (dialog) => {
		questions.push(dialog.type());
		void dialog.dismiss();
	});
	await page.close({ runBeforeUnload: true });
	await expect.poll(() => questions).toEqual(['beforeunload']);
	expect(page.isClosed()).toBe(false);
	await expect(name).toHaveValue('Example Group');

	await page.getByRole('banner').getByRole('link', { name: 'Status' }).click();
	await asking.getByRole('button', { name: 'Leave' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Status');
	expect(questions).toEqual(['beforeunload']);
});

/** Saves a change made in Settings in another tab, as another session would, and closes it. */
async function saveElsewhere(page: Page, change: (other: Page) => Promise<unknown>): Promise<void> {
	const other = await page.context().newPage();
	await openSettings(other);
	await change(other);
	await bar(other).getByRole('button', { name: 'Review and save' }).click();
	await reviewDialog(other).getByRole('button', { name: 'Save' }).click();
	await expect(reviewDialog(other)).toContainText('The changes are saved.');
	await other.close();
}

test('a change made elsewhere after the review opened makes the save show the new review, and save nothing, until it is confirmed', async ({
	page
}) => {
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Name', { exact: true }).fill('Example Group');
	await (await showSection(page, 'Schedule')).getByLabel('Times a week').selectOption('4');
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'The change records it makes')).toHaveText([
		'Times a week changed from 2 to 4.'
	]);

	await saveElsewhere(page, async (other) =>
		(await showSection(other, 'Schedule')).getByLabel('Times a week').selectOption('3')
	);
	await review.getByRole('button', { name: 'Save' }).click();

	await expect(review).toContainText(
		'The settings changed after this review opened, so nothing was saved. This is what saving does now.'
	);
	await expect(listed(review, 'The change records it makes')).toHaveText([
		'Times a week changed from 3 to 4.'
	]);
	// 3 active questions × 2 providers switched on × 3 times a week × 52 ÷ 12.
	await expect(review).toContainText('About 104 calls a month, instead of 78');
	await expect(page).toBeAccessible();

	// Nothing was saved, as another tab shows.
	const other = await page.context().newPage();
	await openSettings(other);
	await expect(section(other, 'Organisation').getByLabel('Name', { exact: true })).toHaveValue(
		held.name
	);
	await expect((await showSection(other, 'Schedule')).getByLabel('Times a week')).toHaveValue('3');

	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await expect(listed(review, 'The change records made')).toHaveText([
		'Times a week changed from 3 to 4.'
	]);
	// Reloaded, the other tab still shows Schedule, which its address keeps.
	await other.reload();
	await expect(section(other, 'Schedule').getByLabel('Times a week')).toHaveValue('4');
	await expect(
		(await showSection(other, 'Organisation')).getByLabel('Name', { exact: true })
	).toHaveValue('Example Group');
});

test('a save leaves a field that was changed elsewhere meanwhile as it was left there', async ({
	page
}) => {
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Name', { exact: true }).fill('Example Group');
	const schedule = await showSection(page, 'Schedule');
	await schedule.getByLabel('Times a week').selectOption('4');

	await saveElsewhere(page, async (other) =>
		(await showSection(other, 'Schedule')).getByLabel('Time of day').fill('08:15')
	);

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'The change records it makes')).toHaveText([
		'Times a week changed from 2 to 4.'
	]);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await review.getByRole('button', { name: 'Close' }).first().click();

	// The page shows the settings as they now are, the time of day as it was left elsewhere.
	await expect(schedule.getByLabel('Time of day')).toHaveValue('08:15');
	await page.reload();
	await expect(schedule.getByLabel('Time of day')).toHaveValue('08:15');
	await expect(schedule.getByLabel('Times a week')).toHaveValue('4');
	await expect(
		(await showSection(page, 'Organisation')).getByLabel('Name', { exact: true })
	).toHaveValue('Example Group');
});

test('a field that breaks a rule shows its error at the field, and the review refuses to save', async ({
	page
}) => {
	await openSettings(page);
	const organisation = section(page, 'Organisation');
	const name = organisation.getByLabel('Name', { exact: true });
	const endings = organisation.getByLabel('Endings');
	await name.fill('');
	await endings.fill('s, ’s');

	await expect(name).toHaveAccessibleDescription('Changed Must not be empty.');
	await expect(endings).toHaveAccessibleDescription(
		/The ending "’s" holds more than letters\. Give letters only, such as "s"\.$/
	);
	await expect(page).toBeAccessible();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(review).toContainText(
		'2 rules are broken, as the fields show. Put them right, then save.'
	);
	await expect(review.getByRole('button', { name: 'Save' })).toBeDisabled();
	await review.getByRole('button', { name: 'Cancel' }).click();

	await name.fill('Example Group');
	await expect(name).toHaveAccessibleDescription('Changed');
	await expect(endings).toHaveAccessibleDescription(/holds more than letters/);
});

test('the measurement start can be moved, removed and set, and the time zone changed', async ({
	page
}) => {
	await openSettings(page);
	const organisation = section(page, 'Organisation');
	const start = organisation.getByLabel('Measurement start');
	const review = reviewDialog(page);
	const openReview = () => bar(page).getByRole('button', { name: 'Review and save' }).click();

	await start.fill('2026-11-01');
	await organisation.getByLabel('Time zone').selectOption('Europe/Stockholm');
	await expect(await showSection(page, 'Schedule')).toContainText(
		'In the organisation’s time zone, Europe/Stockholm.'
	);
	await showSection(page, 'Organisation');
	await openReview();
	await expect(listed(review, 'The change records it makes')).toHaveText([
		'Time zone changed from Europe/London to Europe/Stockholm.',
		'Measurement start moved from 1 Jan 2027 to 1 Nov 2026.'
	]);
	await review.getByRole('button', { name: 'Cancel' }).click();

	await start.fill('');
	await organisation.getByLabel('Time zone').selectOption(held.timeZone);
	await openReview();
	await expect(listed(review, 'The change records it makes')).toHaveText([
		'Measurement start removed: 1 Jan 2027.'
	]);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(start).toHaveValue('');

	await start.fill('2026-11-02');
	await openReview();
	await expect(listed(review, 'The change records it makes')).toHaveText([
		'Measurement start set: 2 Nov 2026.'
	]);
});

test('at phone width, the sections, the bar and the review fit the screen, and pass the accessibility check', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await openSettings(page);
	await changeNameEndingsAndSchedule(page);
	await expect(bar(page).getByRole('button', { name: 'Review and save' })).toBeInViewport();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await expect(page).toBeAccessible();

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review.getByRole('region', { name: /^The hits of/ })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
	await expect(page).toBeAccessible();
});

/** The region of the page that holds its toasts. */
function toasts(page: Page): Locator {
	return page.getByRole('region', { name: /^(Notifications|Aviseringar)/ });
}

/** The name of the organisation, as it is held. */
async function heldName(db: TestDatabase['db']): Promise<string> {
	const [{ name }] = await db.select({ name: organisation.name }).from(organisation);
	return name;
}

/** Makes the database refuse every new row of a table, as a fault inside the tool would, until the test is done with it. */
async function refuseRowsOf(db: TestDatabase['db'], table: string): Promise<() => Promise<void>> {
	await db.execute(
		sql.raw(`create function refuse_row() returns trigger language plpgsql
			as $$ begin raise exception 'a fault inside the tool'; end $$;
			create trigger refuse_row before insert on "${table}"
			for each row execute function refuse_row()`)
	);
	return async () => {
		await db.execute(sql.raw(`drop trigger refuse_row on "${table}"; drop function refuse_row()`));
	};
}

test('a save whose answer is lost says that the tool can’t yet tell whether the settings were saved, and then that they were, and clears the draft', async ({
	page,
	context,
	app
}) => {
	await openSettings(page);
	await changeNameEndingsAndSchedule(page);
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'The change records it makes')).toHaveText(records);

	// The save is made, and the network is cut before its answer comes.
	await page.route(
		(url) => url.search === '?/save',
		async (route) => {
			await route.fetch();
			await context.setOffline(true);
			await route.abort('internetdisconnected');
		}
	);
	try {
		await review.getByRole('button', { name: 'Save' }).click();

		await expect(review).toContainText(
			'The tool did not answer, so it can’t yet tell whether the settings were saved. It finds out as soon as it can be reached…'
		);
		await expect(review).not.toContainText('Nothing was saved');
		await expect(review.getByRole('button', { name: 'Save' })).toBeDisabled();
		await page.keyboard.press('Escape');
		await expect(review).toBeVisible();
		await expect(page).toBeAccessible();
	} finally {
		await context.setOffline(false);
	}

	await expect(review).toContainText('The tool can be reached again, and the settings were saved.');
	// The page loads the settings as they now are.
	await expect(page.getByRole('banner')).toContainText('Example Group');
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(bar(page)).toBeHidden();
	await expect(
		(await showSection(page, 'Organisation')).getByLabel('Name', { exact: true })
	).toHaveValue('Example Group');
	expect(await heldName(app.database.db)).toBe('Example Group');
});

test('a save cut off before it is sent says, once the tool can be reached, that nothing was saved, keeps the draft, and shows what saving does now', async ({
	page,
	context,
	app
}) => {
	await openSettings(page);
	await changeNameEndingsAndSchedule(page);
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'The change records it makes')).toHaveText(records);

	await context.setOffline(true);
	try {
		await review.getByRole('button', { name: 'Save' }).click();
		await expect(review).toContainText('it can’t yet tell whether the settings were saved');
	} finally {
		await context.setOffline(false);
	}

	await expect(review).toContainText(
		'The tool can be reached again, but nothing was saved. This is what saving does now.'
	);
	await expect(listed(review, 'The change records it makes')).toHaveText(records);
	expect(await heldName(app.database.db)).toBe(held.name);
	await expect(page).toBeAccessible();
	await review.getByRole('button', { name: 'Cancel' }).click();
	await expect(bar(page)).toContainText('4 changes are not saved');
	await expect(
		(await showSection(page, 'Organisation')).getByLabel('Name', { exact: true })
	).toHaveValue('Example Group');

	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	await review.getByRole('button', { name: 'Save' }).click();
	await expect(review).toContainText('The changes are saved.');
	expect(await heldName(app.database.db)).toBe('Example Group');
});

test('a save that fails in the tool says so, with a reference that the log holds, and keeps the draft', async ({
	page,
	app
}) => {
	const { db } = app.database;
	await openSettings(page);
	await changeNameEndingsAndSchedule(page);
	await bar(page).getByRole('button', { name: 'Review and save' }).click();
	const review = reviewDialog(page);
	await expect(listed(review, 'The change records it makes')).toHaveText(records);

	const allow = await refuseRowsOf(db, 'change_record');
	try {
		await review.getByRole('button', { name: 'Save' }).click();

		await expect(review).toContainText(
			'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server.'
		);
		// Where the tool failed, the page can't tell, so it doesn't say that nothing was saved.
		await expect(review).not.toContainText('Nothing was saved');
		const reference = /Reference: ([0-9A-Z]{8})/.exec((await review.textContent())!)![1];
		await expect
			.poll(() => app.logged())
			.toContain(`error app [${reference}]: POST /(tool)/settings?/save, role administrator`);
		await expect(page).toBeAccessible();
	} finally {
		await allow();
	}
	await review.getByRole('button', { name: 'Close' }).first().click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
	await expect(bar(page)).toContainText('4 changes are not saved');
	expect(await heldName(db)).toBe(held.name);
});

test('a review that gets no answer says so, and keeps the draft', async ({ page, context }) => {
	await openSettings(page);
	await changeNameEndingsAndSchedule(page);

	await context.setOffline(true);
	try {
		await bar(page).getByRole('button', { name: 'Review and save' }).click();
		const review = reviewDialog(page);
		await expect(review).toContainText('The review could not be made.');
		await expect(review).toContainText(
			'The tool did not answer. Check the connection, and try again.'
		);
		await review.getByRole('button', { name: 'Close' }).first().click();
	} finally {
		await context.setOffline(false);
	}
	await expect(bar(page)).toContainText('4 changes are not saved');
});

test('a users form that fails says so where the administrator is, with a reference, and keeps the draft in another section', async ({
	page,
	app
}) => {
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Name', { exact: true }).fill('Example Group');
	await expect(bar(page)).toContainText('1 change is not saved');
	const users = await showSection(page, 'Users');
	const adding = page.getByRole('region', { name: 'Add a user' });
	await adding.getByLabel('Name').fill('Ada Lovelace');
	await adding.getByLabel('Email').fill('ada@example.com');

	const allow = await refuseRowsOf(app.database.db, 'user');
	try {
		await adding.getByRole('button', { name: 'Add user' }).click();

		const toast = toasts(page).getByRole('listitem').filter({
			hasText: 'The user could not be added.'
		});
		await expect(toast).toContainText(
			'Something went wrong in the tool. Try again, and if it happens again, tell whoever runs the server.'
		);
		const reference = /Reference: ([0-9A-Z]{8})/.exec((await toast.textContent())!)![1];
		await expect
			.poll(() => app.logged())
			.toContain(`error app [${reference}]: POST /(tool)/settings?/add, role administrator`);
	} finally {
		await allow();
	}
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
	await expect(users).toBeVisible();
	await expect(adding.getByLabel('Name')).toHaveValue('Ada Lovelace');
	await expect(adding.getByLabel('Email')).toHaveValue('ada@example.com');
	await expect(bar(page)).toContainText('1 change is not saved');
	await expect(
		(await showSection(page, 'Organisation')).getByLabel('Name', { exact: true })
	).toHaveValue('Example Group');
});

test('a users form whose answer is lost says that the tool can’t tell what came of it, and shows the users as they now are', async ({
	page,
	context
}) => {
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Name', { exact: true }).fill('Example Group');
	const users = await showSection(page, 'Users');
	const adding = page.getByRole('region', { name: 'Add a user' });
	await adding.getByLabel('Name').fill('Grace Hopper');
	await adding.getByLabel('Email').fill('grace-lost@example.com');

	// The user is added, and the answer is lost on its way.
	const add = (url: URL) => url.search === '?/add';
	await page.route(add, async (route) => {
		await route.fetch();
		await route.abort('connectionreset');
	});
	await adding.getByRole('button', { name: 'Add user' }).click();

	const toast = toasts(page).getByRole('listitem').filter({
		hasText: 'The tool did not answer, so it can’t tell whether Grace Hopper was added.'
	});
	await expect(toast).toContainText('The users are now shown as they are.');
	await expect(users.getByRole('row').filter({ hasText: 'grace-lost@example.com' })).toBeVisible();
	await expect(bar(page)).toContainText('1 change is not saved');

	// Where the users can't be loaded either, the page stays as it was.
	await page.unroute(add);
	await adding.getByLabel('Name').fill('Alan Turing');
	await adding.getByLabel('Email').fill('alan-lost@example.com');
	await context.setOffline(true);
	try {
		await adding.getByRole('button', { name: 'Add user' }).click();
		const offline = toasts(page).getByRole('listitem').filter({
			hasText: 'The tool did not answer, so it can’t tell whether Alan Turing was added.'
		});
		await expect(offline).toContainText(
			'The tool did not answer. Check the connection, and try again.'
		);
	} finally {
		await context.setOffline(false);
	}
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
	await expect(adding.getByLabel('Name')).toHaveValue('Alan Turing');
	await expect(bar(page)).toContainText('1 change is not saved');
});

test('a users form that the tool doesn’t answer within 30 seconds says that it can’t tell what came of it, and keeps the draft', async ({
	page
}) => {
	await page.clock.install();
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Name', { exact: true }).fill('Example Group');
	await showSection(page, 'Users');
	const adding = page.getByRole('region', { name: 'Add a user' });
	await adding.getByLabel('Name').fill('Grace Hopper');
	await adding.getByLabel('Email').fill('grace-unanswered@example.com');
	// The tool never answers.
	await page.route(
		(url) => url.search === '?/add',
		() => {}
	);

	await adding.getByRole('button', { name: 'Add user' }).click();
	const toast = toasts(page).getByRole('listitem').filter({
		hasText: 'The tool did not answer, so it can’t tell whether Grace Hopper was added.'
	});
	await page.clock.runFor(29_000);
	await expect(toast).toHaveCount(0);
	await page.clock.runFor(1_000);

	await expect(toast).toBeVisible();
	await expect(bar(page)).toContainText('1 change is not saved');
	await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('a new password link whose answer is lost says that it can’t be shown, and shows the users as they now are', async ({
	page,
	app
}) => {
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Name', { exact: true }).fill('Example Group');
	const users = await showSection(page, 'Users');
	// Added elsewhere meanwhile, so that the page shows it only once loaded again.
	const grace = await addTestUser(app, { name: 'Grace Hopper' });

	await page.route(
		(url) => url.search === '?/newLink',
		async (route) => {
			await route.fetch();
			await route.abort('connectionreset');
		},
		{ times: 1 }
	);
	await users.getByRole('button', { name: `New password link for ${administrator.name}` }).click();

	const toast = toasts(page)
		.getByRole('listitem')
		.filter({
			hasText: `The tool did not answer, so the new password link for ${administrator.name} can’t be shown. Ask for another, which voids any made meanwhile.`
		});
	await expect(toast).toContainText('The users are now shown as they are.');
	await expect(users.getByRole('row').filter({ hasText: grace.email })).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(bar(page)).toContainText('1 change is not saved');
});

test('a users form that succeeds, after which the page can’t be loaded again, keeps the page and its draft', async ({
	page
}) => {
	await openSettings(page);
	await section(page, 'Organisation').getByLabel('Name', { exact: true }).fill('Example Group');
	await showSection(page, 'Users');
	const adding = page.getByRole('region', { name: 'Add a user' });
	await adding.getByLabel('Name').fill('Alan Turing');
	await adding.getByLabel('Email').fill('alan-kept@example.com');
	// Every request that would load the page's data again fails, as a network
	// that fails just after the action had its answer would.
	const reload = (route: Route) =>
		route.request().method() === 'HEAD' ||
		new URL(route.request().url()).pathname.endsWith('/__data.json')
			? route.abort('connectionfailed')
			: route.fallback();
	await page.route('**/*', reload);
	try {
		await adding.getByRole('button', { name: 'Add user' }).click();

		await expect(page.getByRole('dialog', { name: 'Alan Turing is added' })).toBeVisible();
	} finally {
		await page.unroute('**/*', reload);
	}
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
	await expect(bar(page)).toContainText('1 change is not saved');
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the sections, the bar and the review are in Swedish, with the change records', async ({
		page
	}) => {
		await openSettings(page);
		const organisation = section(page, 'Organisation');
		await expect(organisation.getByLabel('Kortnamn')).toHaveCount(0);
		await expect(organisation).toContainText('Kortnamn');
		await organisation.getByLabel('Namn', { exact: true }).fill('Example Group');
		await organisation.getByLabel('Ändelser').fill('s, es');
		await expect(organisation.getByLabel('Namn', { exact: true })).toHaveAccessibleDescription(
			'Ändrat'
		);

		const schedule = await showSection(page, 'Schema');
		await expect(schedule).toContainText(
			'Ungefär 52 anrop i månaden: 3 frågor, 2 leverantörer, 2 gånger i veckan'
		);
		await schedule.getByLabel('Gånger i veckan').selectOption('4');
		const swedishBar = page.getByRole('region', { name: 'Ändringar som inte är sparade' });
		await expect(swedishBar).toContainText('3 ändringar är inte sparade');
		await expect(swedishBar.getByRole('button', { name: 'Släng' })).toBeVisible();

		await swedishBar.getByRole('button', { name: 'Granska och spara' }).click();
		const review = page.getByRole('dialog', { name: 'Granska och spara' });
		await expect(listed(review, 'Ändringsposterna det gör')).toHaveText([
			'Antal gånger i veckan ändrat från 2 till 4.',
			'Ändelser ändrade från ”s” till ”es” och ”s”.'
		]);
		await expect(listed(review, 'Ändras utan ändringspost')).toHaveText([
			'Organisationens namn, från ”Example Ltd” till ”Example Group”'
		]);
		await expect(listed(review, 'Det som tar tid eller kostar')).toHaveText([
			'Räknar om träffarna i 5 svar'
		]);
		await expect(review).toContainText('Ungefär 104 anrop i månaden, i stället för 52');
		await expect(page).toBeAccessible();

		await review.getByRole('button', { name: 'Spara' }).click();
		await expect(review).toContainText('Ändringarna är sparade.');
		const hits = review.getByRole('region', { name: 'Träffarna i 5 svar, omräknade' });
		await expect(hits.getByRole('columnheader')).toHaveText([
			'Bevakat varumärke',
			'Svar med omnämnande',
			'Svar med hänvisning',
			'Före',
			'Efter',
			'Före',
			'Efter'
		]);
	});
});

test.describe('an observer', () => {
	test.use({ storageState: { cookies: [], origins: [] } });

	test('is refused a review and a save of the settings, with 403', async ({ page, app }) => {
		const password = 'a password long enough';
		const grace = await addTestUser(app, { name: 'Grace Hopper', password });
		await signIn(page, grace.email, password);
		const edits = JSON.stringify([{ edit: 'organisation', set: { name: 'Example Group' } }]);

		for (const action of ['review', 'save', 'wasSaved']) {
			const response = await page.request.post(`/settings?/${action}`, {
				form: { edits, fingerprint: 'any' },
				headers: { origin: app.url }
			});
			expect(response.status()).toBe(403);
		}
		const [{ name }] = await app.database.db.select({ name: organisation.name }).from(organisation);
		expect(name).toBe(held.name);
	});
});

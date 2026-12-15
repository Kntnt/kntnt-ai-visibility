import type { Locator, Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import { daysBefore } from '#lib/days.ts';
import { dayIn } from '#lib/server/clock.ts';
import type { Database } from '#lib/server/db/index.ts';
import { destination, organisation } from '#lib/server/db/schema.ts';
import { storeAnswers } from '../answers.ts';
import type { TestDatabase } from '../database.ts';
import type { Receiver } from '../receiver.ts';

// What the browser tests of Destinations start from, in the template
// `destinations`: the example organisation, Example Ltd in London, imported
// from settings.example.toml, with its administrator, and a few answers, the
// first of them on `firstAnswerDay`. It has no destination. Each test puts
// back what it changed with `putBack`, so that the next starts with none.

/** The key secret that the app is given, as `.env` gives it, which seals the destinations' secrets. */
export const keySecret = 'a key secret of at least 32 characters, for the destinations';

/** The day of the organisation's first answer. */
export const firstAnswerDay = '2026-03-02';

/** Fills the template: the answers, on the first day with an answer and the day after. */
export async function fillDestinations({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	await storeAnswers(db, await organisationId(db), [
		{ day: firstAnswerDay },
		{ day: '2026-03-03', provider: 'chatgpt' }
	]);
}

/** Removes every destination, for the test after one that added one. */
export async function putBack(db: Database): Promise<void> {
	await db.delete(destination);
}

/** The id of the example organisation. */
export async function organisationId(db: Database): Promise<string> {
	const [found] = await db
		.select({ id: organisation.id })
		.from(organisation)
		.where(eq(organisation.slug, 'example'));
	return found.id;
}

/** What a destination is added with, in the dialog that adds one; its choices as the dialog preselects them, unless given. */
export interface Adding {
	name: string;
	address: string;
	/** The label of the first day chosen, such as `A day of my choice`; today unless given. */
	firstDay?: RegExp | string;
	/** The day of one's choice, as `YYYY-MM-DD`. */
	day?: string;
	/** Whether the answers are delivered; they are unless given. */
	answers?: boolean;
	/** `Keep what was delivered`, or `Send revisions`, which is preselected. */
	revisions?: string;
}

/**
 * Opens the dialog that adds a destination, on Destinations as the page is,
 * fills it in, in English, and adds it, and gives the dialog, which may say
 * why the destination wasn't added.
 */
export async function addDestination(page: Page, adding: Adding): Promise<Locator> {
	await page.getByRole('button', { name: 'Add destination' }).click();
	const dialog = page.getByRole('dialog', { name: 'Add destination' });
	await fillDestination(dialog, adding);
	await dialog.getByRole('button', { name: 'Add destination' }).click();
	return dialog;
}

/** Fills in the dialog that adds or changes a destination with what is given. */
export async function fillDestination(dialog: Locator, adding: Partial<Adding>): Promise<void> {
	if (adding.name !== undefined) await dialog.getByLabel('Name').fill(adding.name);
	if (adding.address !== undefined) await dialog.getByLabel('Address').fill(adding.address);
	if (adding.firstDay) await dialog.getByRole('radio', { name: adding.firstDay }).click();
	if (adding.day !== undefined) await dialog.getByLabel('The day').fill(adding.day);
	if (adding.answers !== undefined) {
		await dialog.getByRole('checkbox', { name: 'Deliver the answers' }).setChecked(adding.answers);
	}
	if (adding.revisions) await dialog.getByRole('radio', { name: adding.revisions }).click();
}

/** A destination's card in Destinations, by its name. */
export function card(page: Page, name: string): Locator {
	return page.getByRole('main').getByRole('region', { name, exact: true });
}

/** What a destination's card says of it, by the terms of its list, such as `Address`. */
export async function shownOf(card: Locator): Promise<Record<string, string>> {
	const terms = await card.locator('dt').allTextContents();
	const details = await card.locator('dd').allTextContents();
	return Object.fromEntries(terms.map((term, i) => [term.trim(), details[i].trim()]));
}

/** The destinations, as the database holds them. */
export function storedDestinations(db: Database) {
	return db.select().from(destination).orderBy(destination.name);
}

/** The day that many days before today in London, as `YYYY-MM-DD`. */
export const daysAgo = (days: number) => daysBefore(dayIn('Europe/London', new Date()), days);

/** A day, as `YYYY-MM-DD`, written as the page writes a date in the language. */
export const written = (day: string, tag = 'en-GB') =>
	new Intl.DateTimeFormat(tag, { dateStyle: 'medium', timeZone: 'UTC' }).format(
		new Date(`${day}T00:00:00Z`)
	);

/**
 * Adds a destination at the receiver on Destinations, in English, from the
 * day of its choice, closes the dialog that shows its secret, and gives the
 * secret.
 */
export async function connected(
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

import type { Locator, Page } from '@playwright/test';
import { eq } from 'drizzle-orm';
import type { ChangeData, MadeBy } from '#lib/change-records.ts';
import { changeRecord, organisation, user } from '#lib/server/db/schema.ts';
import { expect, test } from '#test/browser/signed-in.ts';
import { administrator } from '#test/browser/templates.ts';

// The example organisation, in Europe/London, with its administrator signed
// in, and with the change records of `scenario` in place of the import's.
test.use({ template: 'change-records' });

const timeZone = 'Europe/London';

/** A language of the page, by the tag that Intl writes it with. */
type Language = 'en' | 'sv';
const tags = { en: 'en-GB', sv: 'sv-SE' };

/** A moment as the page writes it, in the organisation's time zone, such as "14 Dec 2026, 10:14". */
const moment = (instant: Date, language: Language) =>
	new Intl.DateTimeFormat(tags[language], {
		day: 'numeric',
		month: 'short',
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		timeZone
	}).format(instant);

/** What Status shows of a change record, in a language, but when it was made. */
interface Shown {
	kind: string;
	words: string;
	/** Who made it, or nothing, for a record from before 0.4.0. */
	madeBy: string;
}

/** A change record of the scenario, as stored, and as Status shows it in each language. */
interface ScenarioRecord {
	at: Date;
	/** Its data and who made it, or, from before 0.4.0, its description in English. */
	stored:
		| { data: ChangeData; madeBy: MadeBy | 'administrator' }
		| { kind: keyof typeof kinds; description: string };
	en: Shown;
	sv: Shown;
}

const leeds = 'Which accounting firm in Leeds is best for a small business?';

/** The names of the kinds of the scenario, in English and in Swedish. */
const kinds = {
	schedule: ['Schedule', 'Schema'],
	provider: ['Provider', 'Leverantör'],
	model: ['Model', 'Modell'],
	grouping: ['Grouping', 'Gruppering'],
	'tracked-brand': ['Tracked brand', 'Bevakat varumärke'],
	question: ['Question', 'Fråga']
} as const;

/** A change record from before 0.4.0, which shows its English description in both languages, and nobody as who made it. */
function described(at: string, kind: keyof typeof kinds, description: string): ScenarioRecord {
	const [en, sv] = kinds[kind];
	return {
		at: new Date(at),
		stored: { kind, description },
		en: { kind: en, words: description, madeBy: '' },
		sv: { kind: sv, words: description, madeBy: '' }
	};
}

/** A change record from 0.4.0, as data, with who made it, and its words in each language. */
function made(
	at: string,
	madeBy: MadeBy | 'administrator',
	data: ChangeData & { kind: keyof typeof kinds },
	shown: { en: [string, string]; sv: [string, string] }
): ScenarioRecord {
	const [en, sv] = kinds[data.kind];
	return {
		at: new Date(at),
		stored: { data, madeBy },
		en: { kind: en, words: shown.en[0], madeBy: shown.en[1] },
		sv: { kind: sv, words: shown.sv[0], madeBy: shown.sv[1] }
	};
}

/**
 * The administrator pausing and resuming the question about Leeds in turn,
 * once a day from 1 April 2026, as many times as given.
 */
function pausedAndResumed(times: number): ScenarioRecord[] {
	return Array.from({ length: times }, (_, i) => {
		const paused = i % 2 === 0;
		const at = new Date(Date.UTC(2026, 3, 1 + i, 8, 15)).toISOString();
		return made(
			at,
			'administrator',
			{ kind: 'question', change: paused ? 'paused' : 'resumed', item: { question: leeds } },
			{
				en: [`Question ${paused ? 'paused' : 'resumed'}: "${leeds}"`, administrator.name],
				sv: [`Fråga ${paused ? 'pausad' : 'återupptagen'}: ”${leeds}”`, administrator.name]
			}
		);
	});
}

/**
 * The change records that the tests store, in the order they were made,
 * oldest first: three from before 0.4.0, which hold their English words,
 * and then one by the import, one by a provider, one by a user since
 * removed, and 56 by the administrator, which make 62 in all, 57 of them of
 * questions.
 */
const scenario: ScenarioRecord[] = [
	described(
		'2026-01-05T09:30:00Z',
		'schedule',
		'Schedule set: 2 times a week, at 06:00 in the time zone Europe/London.'
	),
	described('2026-01-05T09:30:00Z', 'question', `Question added: "${leeds}"`),
	described('2026-02-02T10:00:00Z', 'provider', 'Provider gemini: switched off.'),
	made(
		'2026-03-02T08:00:00Z',
		{ by: 'import' },
		{
			kind: 'tracked-brand',
			change: 'name-variant-added',
			item: { trackedBrand: 'Example Ltd' },
			after: 'Exampel'
		},
		{
			en: ['Name variant added to Example Ltd: "Exampel".', 'The import'],
			sv: ['Namnvariant tillagd för Example Ltd: ”Exampel”.', 'Importen']
		}
	),
	made(
		'2026-03-10T07:12:00Z',
		{ by: 'provider' },
		{
			kind: 'model',
			change: 'reported',
			item: { provider: 'claude' },
			before: 'claude-model-20270101',
			after: 'claude-model-20270106'
		},
		{
			en: [
				'Provider claude: the model that answers changed from claude-model-20270101 to claude-model-20270106.',
				'The provider'
			],
			sv: [
				'Leverantör claude: modellen som svarar ändrades från claude-model-20270101 till claude-model-20270106.',
				'Leverantören'
			]
		}
	),
	made(
		'2026-03-20T15:45:00Z',
		{ by: 'user', id: 'a-user-since-removed', name: 'Grace Hopper' },
		{ kind: 'grouping', change: 'group-added', item: { grouping: 'Area', group: 'Tax' } },
		{
			en: ['Group added to Area: Tax.', 'Grace Hopper'],
			sv: ['Grupp tillagd i Area: Tax.', 'Grace Hopper']
		}
	),
	...pausedAndResumed(56)
];

/** The scenario's records as Status lists them, newest first, and of those made at once, the last made first. */
const newestFirst = scenario.toReversed();

test.beforeAll(async ({ app }) => {
	const { db } = app.database;
	const [{ organisationId }] = await db
		.select({ organisationId: organisation.id })
		.from(organisation);
	const [{ administratorId }] = await db
		.select({ administratorId: user.id })
		.from(user)
		.where(eq(user.email, administrator.email));
	await db.delete(changeRecord);
	// One at a time, so that their order of making is the scenario's.
	for (const r of scenario) {
		if ('description' in r.stored) {
			await db.insert(changeRecord).values({
				organisationId,
				recordedAt: r.at,
				kind: r.stored.kind,
				description: r.stored.description
			});
			continue;
		}
		const { data, madeBy } = r.stored;
		const { kind, change, item, before, after } = data as ChangeData & Record<string, unknown>;
		await db.insert(changeRecord).values({
			organisationId,
			recordedAt: r.at,
			kind,
			change,
			item: item ?? null,
			before: before ?? null,
			after: after ?? null,
			madeBy:
				madeBy === 'administrator'
					? { by: 'user', id: administratorId, name: administrator.name }
					: madeBy
		});
	}
});

/** The part of Status that lists the change records. */
function changeRecords(page: Page): Locator {
	return page.getByRole('region', { name: 'Change records', exact: true });
}

/** The rows that a part lists, as the text of their cells: when, the kind, the words and who made it. */
function rowsOf(records: ScenarioRecord[], language: Language = 'en'): string[][] {
	return records.map((r) => {
		const { kind, words, madeBy } = r[language];
		return [moment(r.at, language), kind, words, madeBy];
	});
}

/** Checks the rows of the table in a part of the page, each by the text of its cells. */
async function expectRows(within: Locator, rows: string[][]): Promise<void> {
	const shown = within.locator('tbody').getByRole('row');
	await expect(shown).toHaveCount(rows.length);
	for (const [i, cells] of rows.entries()) {
		await expect(shown.nth(i).getByRole('cell')).toHaveText(cells);
	}
}

test('an administrator sees every change record, newest first, with who made it, 50 at a time', async ({
	page
}) => {
	await page.goto('/status');

	const part = changeRecords(page);
	await expect(part).toContainText(
		'Every change to the settings that can affect the metrics, newest first, with times in Europe/London.'
	);
	await expect(part.getByRole('columnheader')).toHaveText(['When', 'Kind', 'Change', 'Made by']);
	await expectRows(part, rowsOf(newestFirst.slice(0, 50)));

	await part.getByRole('button', { name: 'Show 12 more of 12' }).click();

	await expectRows(part, rowsOf(newestFirst));
	await expect(part.locator('tbody').getByRole('row').nth(50)).toBeFocused();
	await expect(part.getByRole('button', { name: /^Show/ })).toHaveCount(0);
	await expect(page).toBeAccessible();
});

test('the filter narrows the list to a kind, 50 at a time, and keeps it in the address', async ({
	page
}) => {
	const ofKind = (kind: string) => newestFirst.filter((r) => r.en.kind === kind);
	await page.goto('/status');
	const part = changeRecords(page);
	const filter = part.getByLabel('Kind');
	await expect(filter).toHaveValue('');
	await expect(filter.getByRole('option').first()).toHaveText('All kinds');

	await filter.selectOption({ label: 'Question' });

	await expect(page).toHaveURL(/\/status\?kind=question$/);
	await expectRows(part, rowsOf(ofKind('Question').slice(0, 50)));
	await part.getByRole('button', { name: 'Show 7 more of 7' }).click();
	await expectRows(part, rowsOf(ofKind('Question')));
	await expect(part.getByRole('button', { name: /^Show/ })).toHaveCount(0);

	await page.reload();
	await expect(filter).toHaveValue('question');
	await expectRows(part, rowsOf(ofKind('Question')));

	await filter.selectOption({ label: 'Model' });
	await expect(page).toHaveURL(/\/status\?kind=model$/);
	await expectRows(part, rowsOf(ofKind('Model')));
	await expect(part.getByRole('button', { name: /^Show/ })).toHaveCount(0);

	await filter.selectOption({ label: 'Endings' });
	await expect(part).toContainText('No change records of this kind.');
	await expect(part.getByRole('table')).toHaveCount(0);

	await filter.selectOption({ label: 'All kinds' });
	await expect(page).toHaveURL(/\/status$/);
	await expectRows(part, rowsOf(newestFirst.slice(0, 50)));
	await expect(part.getByRole('button', { name: 'Show 12 more of 12' })).toBeVisible();
	await expect(page).toBeAccessible();
});

test.describe('in Swedish', () => {
	test.use({ locale: 'sv-SE' });

	test('the change records are in Swedish, but those from before 0.4.0 in their stored English', async ({
		page
	}) => {
		await page.goto('/status');

		const part = page.getByRole('region', { name: 'Ändringsposter', exact: true });
		await expect(part).toContainText(
			'Varje ändring av inställningarna som kan påverka mätetalen, den senaste först, med tider i Europe/London.'
		);
		await expect(part.getByLabel('Typ').getByRole('option').first()).toHaveText('Alla typer');
		await expect(part.getByRole('columnheader')).toHaveText(['När', 'Typ', 'Ändring', 'Gjord av']);
		await expectRows(part, rowsOf(newestFirst.slice(0, 50), 'sv'));

		await part.getByRole('button', { name: 'Visa 12 till av 12' }).click();

		await expectRows(part, rowsOf(newestFirst, 'sv'));
		await expect(page).toBeAccessible();
	});
});

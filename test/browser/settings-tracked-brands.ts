import { eq, sql } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import { changeRecord, domain, organisation, trackedBrand } from '#lib/server/db/schema.ts';
import { recalculateHits } from '#lib/server/hits.ts';
import { storeAnswers, type AnswerOptions } from '../answers.ts';
import { proposedPattern } from '../../src/worker/settings/file.ts';
import type { TestDatabase } from '../database.ts';

// The settings that the browser tests of Settings' Tracked brands section
// start from, in the template `settings-tracked-brands`: the example organisation,
// imported from settings.example.toml, with its administrator, no
// measurement start, so that every answer counts on the Overview, and a few
// answers from Claude, analysed by the real analysis. Each test starts from
// these tracked brands, which `putBack` puts back.
//
// A test's expected figures come from this description, not from the
// settings module.

/** The tracked brands, as settings.example.toml gives them, the own brand first. */
export const trackedBrands = [
	{
		name: 'Example Ltd',
		own: true,
		nameVariants: ['Example Ltd', 'Example Limited', 'Exampel'],
		domains: [
			{ name: 'example.com', pattern: proposedPattern('example.com') },
			{ name: 'example.org', pattern: '^https?://(www\\.)?example\\.org/accounting/' }
		]
	},
	{
		name: 'Sample & Co',
		own: false,
		nameVariants: ['Sample & Co', 'Sample and Co'],
		domains: [{ name: 'sample.example', pattern: proposedPattern('sample.example') }]
	},
	{ name: 'Demo Partners', own: false, nameVariants: ['Demo Partners'], domains: [] }
];

/**
 * The answers, one a day in November 2026, each with the tracked brands it
 * mentions and cites. "Sample Company" is no name variant yet.
 */
export const answers: (AnswerOptions & { mentions: string[]; cites: string[] })[] = [
	{
		day: '2026-11-02',
		text: 'Example Ltd is a safe choice.',
		mentions: ['Example Ltd'],
		cites: []
	},
	{ day: '2026-11-03', text: 'Sample & Co answers quickly.', mentions: ['Sample & Co'], cites: [] },
	{ day: '2026-11-04', text: 'Sample and Co has low fees.', mentions: ['Sample & Co'], cites: [] },
	{ day: '2026-11-05', text: 'Sample Company is new.', mentions: [], cites: [] },
	{
		day: '2026-11-06',
		text: 'Demo Partners helps.',
		sourceReferences: [{ title: 'Fees', url: 'https://sample.example/fees' }],
		mentions: ['Demo Partners'],
		cites: ['Sample & Co']
	}
];

/** The days of the answers, as the Overview's address gives a period. */
export const november = { from: '2026-11-02', to: '2026-11-06' };

/** Fills the template: the example organisation, with its administrator, no measurement start, and the answers. */
export async function fillTrackedBrands({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	const id = await organisationId(db);
	await db.update(organisation).set({ measurementStart: null }).where(eq(organisation.id, id));
	await storeAnswers(
		db,
		id,
		answers.map(({ day, text, sourceReferences }) => ({ day, text, sourceReferences }))
	);
}

/**
 * Puts the tracked brands back as `trackedBrands` describes them, removes the
 * change records that a user made, and works the hits out again, for the
 * test after one that saved.
 */
export async function putBack(db: Database): Promise<void> {
	const id = await organisationId(db);
	await db.transaction(async (tx) => {
		await tx.delete(trackedBrand).where(eq(trackedBrand.organisationId, id));
		for (const [position, brand] of trackedBrands.entries()) {
			const [{ brandId }] = await tx
				.insert(trackedBrand)
				.values({
					organisationId: id,
					name: brand.name,
					own: brand.own,
					nameVariants: brand.nameVariants,
					position
				})
				.returning({ brandId: trackedBrand.id });
			if (brand.domains.length > 0) {
				await tx
					.insert(domain)
					.values(brand.domains.map((d, i) => ({ ...d, trackedBrandId: brandId, position: i })));
			}
		}
		await tx.delete(changeRecord).where(sql`${changeRecord.madeBy}->>'by' = 'user'`);
		await recalculateHits(tx, id);
	});
}

/** Removes every tracked brand, as in an installation that has none yet. */
export async function removeTrackedBrands(db: Database): Promise<void> {
	const id = await organisationId(db);
	await db.transaction(async (tx) => {
		await tx.delete(trackedBrand).where(eq(trackedBrand.organisationId, id));
		await recalculateHits(tx, id);
	});
}

/** The id of the example organisation. */
async function organisationId(db: Database): Promise<string> {
	const [found] = await db
		.select({ id: organisation.id })
		.from(organisation)
		.where(eq(organisation.slug, 'example'));
	return found.id;
}

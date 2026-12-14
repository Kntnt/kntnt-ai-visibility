import { eq } from 'drizzle-orm';
import { organisation } from '#lib/server/db/schema.ts';
import { storeAnswers, type AnswerOptions } from '../answers.ts';
import type { TestDatabase } from '../database.ts';

// The settings that the browser tests of the domains in Settings' Tracked
// brands section start from, in the template `settings-domains`: the example
// organisation, imported from settings.example.toml, with its administrator,
// and a few answers from Claude, analysed by the real analysis, whose source
// references point to the tracked brands' domains. Each test starts from the
// tracked brands of `settings-tracked-brands.ts`, which its `putBack` puts back.
//
// A test's expected figures come from this description, not from the
// settings module.

export { putBack, trackedBrands } from './settings-tracked-brands.ts';

/**
 * The answers, each with the tracked brands it mentions and cites, by the
 * patterns of settings.example.toml: example.com with its subdomains, and
 * example.org only under /accounting/, for Example Ltd; sample.example with
 * its subdomains for Sample & Co; and no domain for Demo Partners.
 */
export const answers: (AnswerOptions & { mentions: string[]; cites: string[] })[] = [
	{
		day: '2026-11-02',
		text: 'Example Ltd is a safe choice.',
		sourceReferences: [{ title: 'Offer', url: 'https://shop.example.com/offer' }],
		mentions: ['Example Ltd'],
		cites: ['Example Ltd']
	},
	{
		day: '2026-11-03',
		sourceReferences: [{ title: 'Home', url: 'https://www.example.com/' }],
		mentions: [],
		cites: ['Example Ltd']
	},
	{
		day: '2026-11-04',
		sourceReferences: [{ title: 'Tax', url: 'https://example.org/accounting/tax' }],
		mentions: [],
		cites: ['Example Ltd']
	},
	{
		day: '2026-11-05',
		text: 'Sample & Co is cheap.',
		sourceReferences: [{ title: 'Fees', url: 'https://sample.example/fees' }],
		mentions: ['Sample & Co'],
		cites: ['Sample & Co']
	},
	{
		day: '2026-11-06',
		text: 'Demo Partners helps.',
		sourceReferences: [{ title: 'Advice', url: 'https://demo.example/advice' }],
		mentions: ['Demo Partners'],
		cites: []
	}
];

/** Fills the template: the example organisation, with its administrator, and the answers. */
export async function fillDomains({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	const [{ id }] = await db
		.select({ id: organisation.id })
		.from(organisation)
		.where(eq(organisation.slug, 'example'));
	await storeAnswers(
		db,
		id,
		answers.map(({ day, text, sourceReferences }) => ({ day, text, sourceReferences }))
	);
}

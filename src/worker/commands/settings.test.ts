import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { organisation } from '#lib/server/db/schema.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import { readHeldSettings } from '../settings/held.ts';
import { review, save } from '../settings/review-and-save.ts';
import { settings } from './settings.ts';

/** Settings with a little of everything, a question in quotes among them. */
const everything = settingsFile(
	{ endings: ['s', 'ns'], measurementStart: '2027-01-01' },
	domain('example.com'),
	provider('claude'),
	provider('gemini', { switched_on: 'false', country: undefined }),
	groupings({ Area: ['Accounting', 'Payroll'], Place: ['York', 'Leeds'] }),
	brand('Sample & Co', ['Sample & Co', 'Sample and Co']),
	domain('sample.test', '^https://sample\\.test/(en|sv)/'),
	question('Which firm is best?', 'groups = ["Leeds", "Accounting"]'),
	question('Who is cheapest?'),
	`\n[[questions]]\ntext = 'Is "Sample & Co" good at payroll?'\ngroups = ["Payroll"]\npaused = true\n`
);

describe('settings', () => {
	let collection: Collection;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
	});
	afterEach(() => collection.stop());

	/** Runs `settings`, and gives what it printed as the text of a file. */
	async function written() {
		collection.output.length = 0;
		await collection.command(settings);
		return collection.output.join('\n') + '\n';
	}

	/** Archives the question in Settings, which leaves it in its place among the others. */
	async function archiveInSettings(text: string) {
		const { db } = collection.database;
		const [{ id: organisationId }] = await db.select({ id: organisation.id }).from(organisation);
		const held = await readHeldSettings(db, organisationId);
		const { id } = held.questions.find((q) => q.text === text)!;
		const request = {
			organisationId,
			edits: [{ edit: 'archive-question' as const, id }],
			providers: collection.providers
		};
		const { fingerprint } = await review(db, request);
		const madeBy = { by: 'user' as const, id: 'user-ada', name: 'Ada Lovelace' };
		await save(db, { ...request, madeBy, at: new Date(), fingerprint });
	}

	it('writes a settings file that, imported, changes nothing and makes no change record', async () => {
		await collection.importSettings(everything);
		await archiveInSettings('Who is cheapest?');
		const file = await written();

		expect(await collection.importSettings(file)).toEqual([
			'The settings of Example Ltd (example) are unchanged.',
			'The settings give about 30 calls a month: 1 active question, 1 provider switched on, 7 times a week.'
		]);
		expect(await written()).toBe(file);
	});
});

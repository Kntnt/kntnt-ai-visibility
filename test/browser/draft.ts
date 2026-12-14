import { eq, sql } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import { changeRecord, organisation, schedule } from '#lib/server/db/schema.ts';
import { recalculateHits } from '#lib/server/hits.ts';
import { storeAnswers, type AnswerOptions } from '../answers.ts';
import type { TestDatabase } from '../database.ts';

// The settings that the browser tests of Settings' draft start from, in the
// template `settings-draft`: the example organisation, imported from
// settings.example.toml, with its administrator, and a few answers from
// Claude, analysed by the real analysis. Each test puts back what it saved
// with `putBack`, so that the next starts from the same settings.
//
// A test's expected figures come from this description, not from the
// settings module.

/** The organisation and its schedule, as settings.example.toml gives them. */
export const held = {
	slug: 'example',
	name: 'Example Ltd',
	timeZone: 'Europe/London',
	endings: ['s'],
	measurementStart: '2027-01-01',
	timesAWeek: 2,
	timeOfDay: '06:00',
	/** Of the four questions, one is paused. */
	activeQuestions: 3,
	/** Claude and ChatGPT; Gemini is switched off. */
	providersSwitchedOn: 2
};

/**
 * The answers, each with the tracked brands it mentions and cites. Two of the
 * mentions are found only with the ending "s".
 */
export const answers: (AnswerOptions & { mentions: string[]; cites: string[] })[] = [
	{
		day: '2026-11-02',
		text: 'Example Ltd is a safe choice.',
		mentions: ['Example Ltd'],
		cites: []
	},
	{
		day: '2026-11-03',
		text: 'Example Ltds advisers answer quickly.',
		mentions: ['Example Ltd'],
		cites: []
	},
	{ day: '2026-11-04', text: 'Sample & Cos fees are low.', mentions: ['Sample & Co'], cites: [] },
	{
		day: '2026-11-05',
		text: 'Nobody.',
		sourceReferences: [{ title: 'Advice', url: 'https://example.com/advice' }],
		mentions: [],
		cites: ['Example Ltd']
	},
	{ day: '2026-11-06', text: 'Demo Partners helps.', mentions: ['Demo Partners'], cites: [] }
];

/** Fills the template: the example organisation, with its administrator, and the answers. */
export async function fillDraft({ db }: Pick<TestDatabase, 'db'>): Promise<void> {
	await storeAnswers(
		db,
		await organisationId(db),
		answers.map(({ day, text, sourceReferences }) => ({ day, text, sourceReferences }))
	);
}

/**
 * Puts the organisation and its schedule back as the template has them,
 * removes the change records that a user made, and works the hits out again,
 * for the test after one that saved.
 */
export async function putBack(db: Database): Promise<void> {
	const id = await organisationId(db);
	await db.transaction(async (tx) => {
		await tx
			.update(organisation)
			.set({
				name: held.name,
				timeZone: held.timeZone,
				endings: held.endings,
				measurementStart: held.measurementStart
			})
			.where(eq(organisation.id, id));
		await tx
			.update(schedule)
			.set({ timesAWeek: held.timesAWeek, timeOfDay: held.timeOfDay })
			.where(eq(schedule.organisationId, id));
		await tx.delete(changeRecord).where(sql`${changeRecord.madeBy}->>'by' = 'user'`);
		await recalculateHits(tx, id);
	});
}

/** The id of the example organisation. */
export async function organisationId(db: Database): Promise<string> {
	const [found] = await db
		.select({ id: organisation.id })
		.from(organisation)
		.where(eq(organisation.slug, held.slug));
	return found.id;
}

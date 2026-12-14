import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { asc, eq, sql } from 'drizzle-orm';
import { changeInWords, type ChangeData } from '#lib/change-records.ts';
import { recordChanges } from '#lib/server/change-records.ts';
import type { Executor } from '#lib/server/db/index.ts';
import { organisation } from '#lib/server/db/schema.ts';
import { answersWithHits, recalculateHits, type AnswersWithHits } from '#lib/server/hits.ts';
import { count, list, number } from '#lib/server/words.ts';
import { CommandError, type Command } from '../command.ts';
import { afterImport, changesBetween, type Change } from '../settings/changes.ts';
import { parseSettingsFile } from '../settings/file.ts';
import { sameOrder, type Settings } from '../settings/settings.ts';
import { readSettings, writeSettings } from '../settings/store.ts';

/**
 * `import <file>`: checks the settings file of the installation's
 * organisation, prints what it changes, and applies every change in one
 * transaction, with a change record for each change that can affect the
 * metrics, and the order the file gives the settings in. When the changes
 * affect what counts as a hit, it works out the hits of every answer of the
 * organisation again in the same transaction, and prints how many answers
 * held a mention and a citation of each tracked brand before and after. A
 * file with errors changes nothing. The runs read the settings from
 * the database alone.
 *
 * An installation holds one organisation: the import creates it when the
 * installation holds none, and refuses a file whose slug is another's. An
 * installation from before 0.3.0 may hold several until it is split; the
 * import then updates the one the file is for, and creates none.
 */
export const importSettings: Command = async ({ db, print, clock, providers }, [path]) => {
	if (!path) throw new CommandError('Name the settings file to import.');

	let text: string;
	try {
		text = await readFile(path, 'utf8');
	} catch (error) {
		throw new CommandError(`The settings file cannot be read: ${(error as Error).message}`);
	}

	const parsed = parseSettingsFile(text, providers);
	if (parsed.errors) {
		const errors = parsed.errors.length === 1 ? 'an error' : count(parsed.errors.length, 'error');
		throw new CommandError(
			[
				`The settings file has ${errors}, and nothing was changed:`,
				...parsed.errors.map((e) => `  ${e}`)
			].join('\n')
		);
	}
	const file = parsed.settings;
	const { slug, name } = file.organisation;
	const now = new Date(clock.now());

	await db.transaction(async (tx) => {
		// Another import waits until this one is done, so that two imports into
		// an installation with no organisation cannot create one each. The mode
		// lets the rows that refer to an organisation be written meanwhile.
		await tx.execute(sql`lock table ${organisation} in share row exclusive mode`);
		const held = await tx
			.select({ slug: organisation.slug, name: organisation.name })
			.from(organisation)
			.orderBy(asc(organisation.slug));
		if (held.length > 0 && !held.some((o) => o.slug === slug)) {
			throw new CommandError(
				`This installation holds ${list(held.map((o) => `${o.name} (${o.slug})`))}. ` +
					`The file is for ${slug}. An installation holds one organisation` +
					(held.length === 1 ? '.' : ', and one that holds several takes no more.')
			);
		}

		// The worker's analysis of the organisation's answers waits until this
		// import is done. A run that starts and a call that stores its answer do
		// not: the mode leaves the organisation's key to the rows that refer to it.
		let [org] = await tx
			.select({ id: organisation.id })
			.from(organisation)
			.where(eq(organisation.slug, slug))
			.for('no key update');
		const before = org ? await readSettings(tx, slug) : undefined;
		const after = afterImport(before, file);
		const changes = changesBetween(before, after);

		if (before && changes.length === 0) {
			// An order alone changes nothing that is measured, and makes no change record.
			if (sameOrder(before, after)) {
				print(`The settings of ${name} (${slug}) are unchanged.`);
			} else {
				await writeSettings(tx, org.id, after);
				print(
					`The settings of ${name} (${slug}) are unchanged, apart from their order, which is now the file’s.`
				);
			}
			return;
		}
		print(`Changes to the settings of ${name} (${slug}):`);
		if (!org) print('  Organisation added.');
		for (const change of changes) {
			print(`  ${change.kind === null ? change.description : changeInWords(change, 'en')}`);
		}

		// The answers with a hit are counted before the settings are written, to
		// set beside those after. An organisation that had no settings has no
		// answers, and so no hits to work out again.
		const hitsBefore =
			before && changes.some(affectsHits) ? await answersWithHits(tx, org.id) : undefined;

		if (!org) {
			[org] = await tx
				.insert(organisation)
				.values({
					id: randomUUID(),
					slug,
					name,
					timeZone: file.organisation.timeZone,
					createdAt: now
				})
				.returning({ id: organisation.id });
		}
		await writeSettings(tx, org.id, after);
		await recordChanges(
			tx,
			{ organisationId: org.id, recordedAt: now, madeBy: { by: 'import' } },
			changes.filter((change): change is ChangeData => change.kind !== null)
		);
		const recalculated =
			before && hitsBefore ? await workOutHitsAgain(tx, org.id, before, after, hitsBefore) : [];
		print('The changes are applied.');
		for (const line of recalculated) print(line);
	});

	print(callsAMonth(file));
};

/** Whether a change affects what counts as a hit, so that the hits must be worked out again. */
function affectsHits({ kind }: Change): boolean {
	return kind === 'tracked-brand' || kind === 'domain' || kind === 'endings';
}

/**
 * Works out the hits of every answer of the organisation again, once its
 * settings are written, and gives the lines that say how many answers held a
 * mention and a citation of each tracked brand before and after, from the
 * answers with a hit counted before: the own brand first, and the others in
 * the order of the settings. A brand new in the file has no number before.
 */
async function workOutHitsAgain(
	tx: Executor,
	organisationId: string,
	before: Settings,
	after: Settings,
	hitsBefore: Map<string, AnswersWithHits>
): Promise<string[]> {
	const answers = await recalculateHits(tx, organisationId);
	const hitsAfter = await answersWithHits(tx, organisationId);
	const line = (what: string, brand: string, of: keyof AnswersWithHits) => {
		const wasTracked = before.trackedBrands.some((c) => c.name === brand);
		const was = wasTracked ? number(hitsBefore.get(brand)?.[of] ?? 0) : '–';
		const is = number(hitsAfter.get(brand)?.[of] ?? 0);
		return `  ${what} ${brand}: ${was} before, ${is} after.`;
	};
	const brands = [
		...after.trackedBrands.filter((c) => c.own),
		...after.trackedBrands.filter((c) => !c.own)
	];
	return [
		`The hits of ${count(answers, 'answer')} are worked out again. The answers with a hit, before and after:`,
		...brands.flatMap((c) => [
			line('Mentioning', c.name, 'mentioning'),
			line('Citing', c.name, 'citing')
		])
	];
}

/** An average month: a year of 365.25 days, over 12 months of weeks. */
const weeksAMonth = 365.25 / 12 / 7;

function callsAMonth(settings: Settings): string {
	const questions = settings.questions.filter((q) => q.status === 'active').length;
	const providers = settings.providers.filter((p) => p.switchedOn).length;
	const { timesAWeek } = settings.schedule;
	const calls = Math.round(questions * providers * timesAWeek * weeksAMonth);
	return (
		`The settings give about ${number(calls)} calls a month: ` +
		`${count(questions, 'active question')}, ${count(providers, 'provider')} switched on, ` +
		`${count(timesAWeek, 'time')} a week.`
	);
}

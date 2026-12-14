import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { asc, eq, sql } from 'drizzle-orm';
import { changeInWords } from '#lib/change-records.ts';
import { organisation } from '#lib/server/db/schema.ts';
import type { AnswersWithHits } from '#lib/server/hits.ts';
import { count, list, number } from '#lib/server/words.ts';
import { problemInWords } from '#lib/settings-errors.ts';
import { CommandError, type Command } from '../command.ts';
import type { SettingsError } from '../settings/edits.ts';
import { parseSettingsFile } from '../settings/file.ts';
import { editsFromFile } from '../settings/from-file.ts';
import { readHeldSettings } from '../settings/held.ts';
import {
	review,
	save as saveSettings,
	type HitsWorkedOutAgain
} from '../settings/review-and-save.ts';

/**
 * `import <file>`: checks the settings file of the installation's
 * organisation, turns it into edits of the settings it holds, and reviews
 * and saves them through the settings module, as Settings does: it prints
 * what they change, and saves them in one transaction, with a change record
 * for each change that can affect the metrics, made by the import, and the
 * order the file gives the settings in. When the changes affect what counts
 * as a hit, the save works out the hits of every answer of the organisation
 * again, and the import prints how many answers held a mention and a
 * citation of each tracked brand before and after. A file with errors
 * changes nothing. The runs read the settings from the database alone.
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

	const calls = await db.transaction(async (tx) => {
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
		const added = !org;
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

		const request = {
			organisationId: org.id,
			edits: editsFromFile(await readHeldSettings(tx, org.id), file),
			providers
		};
		const reviewed = await review(tx, request);
		if (reviewed.errors.length > 0) throw new CommandError(errorsInFile(reviewed.errors));
		const { records, unrecorded, fingerprint } = reviewed;
		const save = async () => {
			const saved = await saveSettings(tx, {
				...request,
				madeBy: { by: 'import' },
				at: now,
				fingerprint
			});
			if (!saved.saved) throw new Error('The settings changed while they were imported.');
			return saved;
		};

		if (!added && records.length === 0 && unrecorded.every((u) => u.change === 'order')) {
			// An order alone changes nothing that is measured, and makes no change record.
			if (unrecorded.length === 0) {
				print(`The settings of ${name} (${slug}) are unchanged.`);
			} else {
				await save();
				print(
					`The settings of ${name} (${slug}) are unchanged, apart from their order, which is now the file’s.`
				);
			}
			return reviewed.callsAMonth.after;
		}
		print(`Changes to the settings of ${name} (${slug}):`);
		if (added) print('  Organisation added.');
		for (const u of unrecorded) {
			if (u.change === 'organisation-name') {
				print(`  Organisation renamed from "${u.before}" to "${u.after}".`);
			}
		}
		for (const record of records) print(`  ${changeInWords(record, 'en')}`);

		const { hits } = await save();
		print('The changes are applied.');
		if (hits) for (const line of aboutTheHits(hits)) print(line);
		return reviewed.callsAMonth.after;
	});

	print(
		`The settings give about ${number(calls.calls)} calls a month: ` +
			`${count(calls.activeQuestions, 'active question')}, ` +
			`${count(calls.providersSwitchedOn, 'provider')} switched on, ` +
			`${count(calls.timesAWeek, 'time')} a week.`
	);
};

/**
 * The lines that say how many answers held a mention and a citation of each
 * tracked brand before and after the hits were worked out again: the own
 * brand first, and the others in the order of the settings. A brand new in
 * the file has no number before.
 */
function aboutTheHits({ answers, trackedBrands }: HitsWorkedOutAgain): string[] {
	const line = (
		what: string,
		brand: HitsWorkedOutAgain['trackedBrands'][number],
		of: keyof AnswersWithHits
	) =>
		`  ${what} ${brand.name}: ${brand.before ? number(brand.before[of]) : '–'} before, ${number(brand.after[of])} after.`;
	return [
		`The hits of ${count(answers, 'answer')} are worked out again. The answers with a hit, before and after:`,
		...trackedBrands.flatMap((c) => [
			line('Mentioning', c, 'mentioning'),
			line('Citing', c, 'citing')
		])
	];
}

/**
 * The errors that the settings module finds in the settings that the file
 * gives, beyond those of the file itself, each at its item and field.
 */
function errorsInFile(errors: SettingsError[]): string {
	const where = ({ at, field }: SettingsError) => {
		const item =
			at.item === 'organisation' || at.item === 'schedule'
				? at.item
				: at.item === 'provider'
					? `provider ${at.provider}`
					: `${at.item} ${at.id}`;
		return field === undefined ? item : `${item}.${field}`;
	};
	return [
		`The settings file has ${errors.length === 1 ? 'an error' : count(errors.length, 'error')}, and nothing was changed:`,
		...errors.map((e) => `  ${where(e)}: ${problemInWords(e.problem, 'en')}`)
	].join('\n');
}

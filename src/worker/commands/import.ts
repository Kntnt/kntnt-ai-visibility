import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import { changeRecord, organisation } from '#lib/server/db/schema.ts';
import { CommandError, type Command } from '../command.ts';
import { afterImport, changesBetween } from '../settings/changes.ts';
import { parseSettingsFile } from '../settings/file.ts';
import type { Settings } from '../settings/settings.ts';
import { readSettings, writeSettings } from '../settings/store.ts';

/**
 * `import <file>`: checks an organisation's settings file, prints what it
 * changes, and applies every change in one transaction, with a change record
 * for each change that can affect the metrics. A file with errors changes
 * nothing. The runs read the settings from the database alone.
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
		const count = parsed.errors.length === 1 ? 'an error' : `${parsed.errors.length} errors`;
		throw new CommandError(
			[
				`The settings file has ${count}, and nothing was changed:`,
				...parsed.errors.map((e) => `  ${e}`)
			].join('\n')
		);
	}
	const file = parsed.settings;
	const { slug, name } = file.organisation;
	const now = new Date(clock.now());

	await db.transaction(async (tx) => {
		// Another import of the same organisation waits until this one is done.
		let [org] = await tx
			.select({ id: organisation.id })
			.from(organisation)
			.where(eq(organisation.slug, slug))
			.for('update');
		const before = org ? await readSettings(tx, slug) : undefined;
		const after = afterImport(before, file);
		const changes = changesBetween(before, after);

		if (before && changes.length === 0) {
			print(`The settings of ${name} (${slug}) are unchanged.`);
			return;
		}
		print(`Changes to the settings of ${name} (${slug}):`);
		if (!org) print('  Organisation added.');
		for (const change of changes) print(`  ${change.description}`);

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
		const records = changes.flatMap(({ kind, description }) =>
			kind ? [{ organisationId: org.id, recordedAt: now, kind, description }] : []
		);
		if (records.length > 0) await tx.insert(changeRecord).values(records);
		print('The changes are applied.');
	});

	print(callsAMonth(file));
};

/** An average month: a year of 365.25 days, over 12 months of weeks. */
const weeksAMonth = 365.25 / 12 / 7;

function callsAMonth(settings: Settings): string {
	const questions = settings.questions.filter((q) => q.status === 'active').length;
	const providers = settings.providers.filter((p) => p.switchedOn).length;
	const { timesAWeek } = settings.schedule;
	const calls = Math.round(questions * providers * timesAWeek * weeksAMonth);
	return (
		`The settings give about ${calls.toLocaleString('en-GB')} calls a month: ` +
		`${count(questions, 'active question')}, ${count(providers, 'provider')} switched on, ` +
		`${count(timesAWeek, 'time')} a week.`
	);
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { eq } from 'drizzle-orm';
import type { Executor } from '#lib/server/db/index.ts';
import { changeRecord, organisation } from '#lib/server/db/schema.ts';
import { answersWithHits, recalculateHits, type AnswersWithHits } from '#lib/server/hits.ts';
import { count } from '#lib/server/words.ts';
import { CommandError, type Command } from '../command.ts';
import { afterImport, changesBetween, type Change } from '../settings/changes.ts';
import { parseSettingsFile } from '../settings/file.ts';
import type { Settings } from '../settings/settings.ts';
import { readSettings, writeSettings } from '../settings/store.ts';

/**
 * `import <file>`: checks an organisation's settings file, prints what it
 * changes, and applies every change in one transaction, with a change record
 * for each change that can affect the metrics. When the changes affect what
 * counts as a hit, it works out the hits of every answer of the organisation
 * again in the same transaction, and prints how many answers held a hit of
 * each tracked company before and after. A file with errors changes nothing.
 * The runs read the settings from the database alone.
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

		// An organisation that had no settings has no answers, and so no hits to work out again.
		const recalculate =
			before && changes.some(affectsHits)
				? await startRecalculation(tx, org.id, before, after)
				: undefined;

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
		const recalculated = recalculate ? await recalculate() : [];
		print('The changes are applied.');
		for (const line of recalculated) print(line);
	});

	print(callsAMonth(file));
};

/** Whether a change affects what counts as a hit, so that the hits must be worked out again. */
function affectsHits({ kind }: Change): boolean {
	return kind === 'tracked-company' || kind === 'domain' || kind === 'endings';
}

/**
 * Counts the answers that hold a hit of each tracked company, as the hits
 * stand before the settings are written, and gives what is to follow once
 * they are: it works out the hits of every answer of the organisation again,
 * and describes how many answers held a mention of each tracked company
 * before and after, and how many a citation of the own company. A company new
 * in the file has no number before.
 */
async function startRecalculation(
	tx: Executor,
	organisationId: string,
	before: Settings,
	after: Settings
): Promise<() => Promise<string[]>> {
	const hitsBefore = await answersWithHits(tx, organisationId);
	return async () => {
		const answers = await recalculateHits(tx, organisationId);
		const hitsAfter = await answersWithHits(tx, organisationId);
		const line = (what: string, company: string, of: keyof AnswersWithHits) => {
			const wasTracked = before.trackedCompanies.some((c) => c.name === company);
			const was = wasTracked ? number(hitsBefore.get(company)?.[of] ?? 0) : '–';
			const is = number(hitsAfter.get(company)?.[of] ?? 0);
			return `  ${what} ${company}: ${was} before, ${is} after.`;
		};
		const own = after.trackedCompanies.find((c) => c.own)!;
		return [
			`The hits of ${count(answers, 'answer')} are worked out again. The answers with a hit, before and after:`,
			...after.trackedCompanies.map((c) => line('Mentioning', c.name, 'mentioning')),
			line('Citing', own.name, 'citing')
		];
	};
}

const number = (n: number) => n.toLocaleString('en-GB');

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

import { readHeldSettings } from '../settings/held.ts';
import { settingsFileOf, writable, type Required } from '../settings/to-file.ts';
import { CommandError, findOrganisation, readOptions, type Command } from '../command.ts';

/**
 * `settings [--organisation <slug>]`: prints the settings of the
 * installation's organisation as a settings file that `import` reads, to
 * standard output, so that it can be written to a file on the host. It gives
 * the tracked brands, groupings and groups their ids, so that a new name in
 * the file makes a rename, leaves out the archived questions, so that they
 * stay archived, and never writes an API key. Settings that lack what a
 * settings file must give, which Settings can save, it refuses, rather than
 * write a file that `import` refuses.
 */
export const settings: Command = async ({ db, clock, print }, args) => {
	const options = readOptions(args, 'settings [--organisation <slug>]', {});
	const organisation = await findOrganisation(db, options.organisation);
	// One snapshot, so that a save meanwhile is in the file whole or not at all.
	const held = await db.transaction((tx) => readHeldSettings(tx, organisation.id), {
		isolationLevel: 'repeatable read',
		accessMode: 'read only'
	});
	const file = writable(held);
	if ('lacking' in file) throw new CommandError(lacking(file.lacking));
	for (const line of settingsFileOf(file.settings, new Date(clock.now()))) print(line);
};

/** Why the settings can't be written, which lack what a settings file must give. */
function lacking(lacked: Required[]): string {
	const names: Record<Required, string> = { schedule: 'schedule', 'own-brand': 'own brand' };
	const what = lacked.map((r) => `no ${names[r]}`).join(' and ');
	const them = lacked.length > 1 ? 'save them' : lacked[0] === 'schedule' ? 'save one' : 'add one';
	return `The settings have ${what} yet: ${them} in Settings first.`;
}

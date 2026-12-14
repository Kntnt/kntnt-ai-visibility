import { readHeldSettings } from '../settings/held.ts';
import { settingsFileOf } from '../settings/to-file.ts';
import { findOrganisation, readOptions, type Command } from '../command.ts';

/**
 * `settings [--organisation <slug>]`: prints the settings of the
 * installation's organisation as a settings file that `import` reads, to
 * standard output, so that it can be written to a file on the host. It gives
 * the tracked brands, groupings and groups their ids, so that a new name in
 * the file makes a rename, leaves out the archived questions, so that they
 * stay archived, and never writes an API key.
 */
export const settings: Command = async ({ db, clock, print }, args) => {
	const options = readOptions(args, 'settings [--organisation <slug>]', {});
	const organisation = await findOrganisation(db, options.organisation);
	// One snapshot, so that a save meanwhile is in the file whole or not at all.
	const held = await db.transaction((tx) => readHeldSettings(tx, organisation.id), {
		isolationLevel: 'repeatable read',
		accessMode: 'read only'
	});
	for (const line of settingsFileOf(held, new Date(clock.now()))) print(line);
};

import { count } from '#lib/server/words.ts';
import { findOrganisation, readOptions, type Command } from '../command.ts';
import { startRunByHand } from '../runs.ts';

/**
 * `run [--organisation <slug>]`: starts a run by hand for the installation's
 * organisation, which puts every active question to every provider switched
 * on, once. The worker makes the calls; its answers count like any others.
 */
export const run: Command = async ({ db, boss, clock, print }, args) => {
	const options = readOptions(args, 'run [--organisation <slug>]', {});
	const organisation = await findOrganisation(db, options.organisation);
	const started = await startRunByHand({ db, boss, clock }, organisation);
	print(
		`Started a run by hand for ${organisation.name} (${organisation.slug}): ` +
			`${count(started.calls, 'call')}, ${count(started.questions, 'active question')} ` +
			`to ${count(started.providers, 'provider')} switched on.`
	);
};

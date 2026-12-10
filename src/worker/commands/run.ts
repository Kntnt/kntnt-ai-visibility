import { findOrganisation, type Command } from '../command.ts';
import { startRunByHand } from '../runs.ts';

/**
 * `run <organisation>`: starts a run by hand, which puts every active question
 * to every provider switched on, once. The worker makes the calls; its answers
 * count like any others.
 */
export const run: Command = async ({ db, boss, clock, print }, [slug]) => {
	const organisation = await findOrganisation(db, slug);
	const started = await startRunByHand({ db, boss, clock }, organisation);
	print(
		`Started a run by hand for ${organisation.name} (${organisation.slug}): ` +
			`${count(started.calls, 'call')}, ${count(started.questions, 'active question')} ` +
			`to ${count(started.providers, 'provider')} switched on.`
	);
};

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? '' : 's'}`;

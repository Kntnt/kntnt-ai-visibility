import type { Readable } from 'node:stream';
import { parseArgs, type ParseArgsOptionsConfig } from 'node:util';
import { asc } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import { organisation } from '#lib/server/db/schema.ts';
import { list } from '#lib/server/words.ts';
import type { Services } from './services.ts';

/** What a command works with. The CLI gives it the real ones; tests give their own. */
export interface Context extends Services {
	/** Prints a line for the administrator. */
	print: (line: string) => void;
	/**
	 * Writes a file to standard output as it is, byte for byte, as the stream
	 * gives it, and is done once the stream has ended and all of it is written.
	 */
	write: (file: Readable) => Promise<void>;
	/**
	 * Whether standard output is a terminal, rather than a file or a pipe,
	 * which a command writes no binary file to.
	 */
	toTerminal: boolean;
	/**
	 * The installation's public address, such as `https://visibility.example.com`,
	 * from which `link` makes its links, as `publicAddress()` in `env.ts` gives it.
	 */
	publicAddress?: string;
}

/** A command takes the arguments that follow its name on the command line. */
export type Command = (context: Context, args: string[]) => Promise<void>;

/** A failure to tell the administrator about. The CLI prints its message and exits with 1. */
export class CommandError extends Error {}

/**
 * Reads the options of a command that works on the installation's
 * organisation: those it takes, and `--organisation <slug>`, which names the
 * organisation where the installation holds several. Anything else, such as
 * an argument that is no option, is refused with the command's usage.
 */
export function readOptions<const Options extends ParseArgsOptionsConfig>(
	args: string[],
	usage: string,
	options: Options
) {
	try {
		return parseArgs({
			args,
			options: { ...options, organisation: { type: 'string' } },
			strict: true,
			allowPositionals: false
		}).values;
	} catch {
		throw new CommandError(`Write the command as ${usage}`);
	}
}

/**
 * Finds the organisation that a command works on: the installation's only
 * one. An installation from before 0.3.0 may hold several, until it is
 * split, and a command then works on the one whose slug, the name in its
 * settings file, `--organisation` gives.
 */
export async function findOrganisation(db: Database, slug: string | undefined) {
	const organisations = await db.select().from(organisation).orderBy(asc(organisation.slug));
	if (organisations.length === 0) {
		throw new CommandError(
			'This installation holds no organisation yet. ' +
				'Import its settings file first, with import <file>, ' +
				'or set the installation up with link, which can create the organisation too.'
		);
	}

	if (slug === undefined) {
		if (organisations.length === 1) return organisations[0];
		throw severalOrganisations(
			organisations,
			'Until then, name the one to work on, as --organisation <slug>.'
		);
	}

	const named = organisations.find((o) => o.slug === slug);
	if (!named) {
		throw new CommandError(
			`There is no organisation with the slug "${slug}". This installation holds ${held(organisations)}.`
		);
	}
	return named;
}

/** An organisation, as a command names it to the administrator. */
interface Named {
	name: string;
	slug: string;
}

/**
 * The refusal of a command in an installation from before 0.3.0 that holds
 * several organisations: it names them, says that the installation must be
 * split, and then what the command does until it is.
 */
export function severalOrganisations(organisations: Named[], untilThen: string): CommandError {
	return new CommandError(
		`This installation holds several organisations, ${held(organisations)}, ` +
			`and must be split, since an installation holds one. ${untilThen}`
	);
}

/** The organisations by name and slug, such as "demo (demo) and Example Ltd (example)". */
const held = (organisations: Named[]) => list(organisations.map((o) => `${o.name} (${o.slug})`));

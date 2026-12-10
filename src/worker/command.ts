import { eq } from 'drizzle-orm';
import type { Database } from '#lib/server/db/index.ts';
import { organisation } from '#lib/server/db/schema.ts';
import type { Clock } from './clock.ts';
import type { Provider } from './providers.ts';

/** What a command works with. The CLI gives it the real ones; tests give their own. */
export interface Context {
	db: Database;
	/** Prints a line for the administrator. */
	print: (line: string) => void;
	clock: Clock;
	/** The providers the tool can ask, by the name the settings file gives them. */
	providers: Record<string, Provider>;
}

/** A command takes the arguments that follow its name on the command line. */
export type Command = (context: Context, args: string[]) => Promise<void>;

/** A failure to tell the administrator about. The CLI prints its message and exits with 1. */
export class CommandError extends Error {}

/**
 * Finds the organisation that a command names by its slug, the name in its
 * settings file. Commands that work on one organisation take it as their
 * first argument and call this with it.
 */
export async function findOrganisation(db: Database, slug: string | undefined) {
	if (!slug) throw new CommandError('Name the organisation, by the slug in its settings file.');

	const [found] = await db.select().from(organisation).where(eq(organisation.slug, slug));
	if (!found) throw new CommandError(`There is no organisation with the slug "${slug}".`);
	return found;
}

import { findOrganisation, type Command } from '../command.ts';

/** `status <organisation>`: shows how the organisation's collection is going. */
export const status: Command = async ({ db, print }, [slug]) => {
	const organisation = await findOrganisation(db, slug);
	print(`Organisation: ${organisation.name} (${organisation.slug})`);
	print('Database: reached');
};

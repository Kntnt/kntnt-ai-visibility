// Destinations at fake receivers, for the tests of the deliveries at the
// worker's seam.
import { eq } from 'drizzle-orm';
import * as tables from '#lib/server/db/schema.ts';
import { addDestination } from '#lib/server/destinations.ts';
import type { Collection } from './collection.ts';
import type { Receiver } from './receiver.ts';

/** What a destination is connected with. */
export interface Connecting {
	/** Its name; by default `Warehouse`. */
	name?: string;
	firstDay: string;
	/** Whether it gets the answers; by default it does. */
	getsAnswers?: boolean;
	/** Whether it gets revisions, or keeps what was delivered; by default it gets them. */
	getsRevisions?: boolean;
	/** The receiver it is at. */
	at: Receiver;
}

/**
 * Connects a destination of the organisation `example` at a fake receiver,
 * as Destinations adds one, with its secret sealed with the key secret, and
 * gives its id and secret.
 */
export async function connectDestination(
	collection: Collection,
	keySecret: string,
	{ name = 'Warehouse', firstDay, getsAnswers = true, getsRevisions = true, at }: Connecting
): Promise<{ id: string; secret: string }> {
	const { db } = collection.database;
	const [{ id: organisationId }] = await db
		.select({ id: tables.organisation.id })
		.from(tables.organisation)
		.where(eq(tables.organisation.slug, 'example'));
	const added = await addDestination(db, {
		organisationId,
		by: { id: 'user', name: 'Ada Lovelace' },
		at: new Date(collection.clock.now()),
		values: { name, address: `${at.url}/deliveries`, getsAnswers, getsRevisions },
		firstDay,
		keySecret
	});
	if (added.status !== 'added') throw new Error(`${name} was not added.`);
	return added;
}

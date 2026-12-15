// The delivery format, which a receiver reads and the README documents. Each
// delivery is one JSON document, which begins with the format's version, why
// it is sent and the organisation it is of.
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { Executor } from '#lib/server/db/index.ts';
import { organisation } from '#lib/server/db/schema.ts';
import type { Delivery } from './send.ts';

/** The version of the delivery format, which changes when a receiver would read a delivery otherwise. */
export const formatVersion = 1;

/**
 * Why a delivery is sent: `day` for a day sent for the first time,
 * `revision` for a day sent again since its hits or counts changed, `again`
 * for a day sent again on request, or `test` for a test delivery, which holds
 * no data.
 */
export type DeliveryKind = 'day' | 'revision' | 'again' | 'test';

/** The organisation, as a delivery gives it. */
export interface DeliveredOrganisation {
	slug: string;
	name: string;
	timeZone: string;
	/** The first day whose answers count, as `YYYY-MM-DD`, or null where there is none. */
	measurementStart: string | null;
}

/** What every delivery begins with. */
export interface Envelope {
	version: typeof formatVersion;
	kind: DeliveryKind;
	organisation: DeliveredOrganisation;
}

/** The organisation, as a delivery gives it, as it is now. */
export async function deliveredOrganisation(
	db: Executor,
	organisationId: string
): Promise<DeliveredOrganisation> {
	const [found] = await db
		.select({
			slug: organisation.slug,
			name: organisation.name,
			timeZone: organisation.timeZone,
			measurementStart: organisation.measurementStart
		})
		.from(organisation)
		.where(eq(organisation.id, organisationId));
	if (!found) throw new Error(`No organisation has the id ${organisationId}.`);
	return { ...found, measurementStart: found.measurementStart ?? null };
}

/**
 * A test delivery, of the kind `test`, which holds no data: only what every
 * delivery begins with. Each has an id of its own.
 */
export function testDelivery(organisation: DeliveredOrganisation): Delivery {
	const body: Envelope = { version: formatVersion, kind: 'test', organisation };
	return { id: randomUUID(), body };
}

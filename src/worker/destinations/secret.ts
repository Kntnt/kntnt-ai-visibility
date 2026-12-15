// A destination's secret, which signs its deliveries by the Standard Webhooks
// specification. The tool makes it, and stores it sealed with the key secret,
// `AI_VISIBILITY_KEY_SECRET`, as it stores an API key entered in Settings,
// so that a copy of the database alone can't forge a delivery. It is never
// printed or logged.
import { randomBytes } from 'node:crypto';
import { openKey, sealKey } from '../keys.ts';

/** A new secret, as Standard Webhooks makes one: `whsec_` and 32 random bytes in base64. */
export function makeSecret(): string {
	return `whsec_${randomBytes(32).toString('base64')}`;
}

/**
 * What a destination's secret is sealed for, so that one destination's
 * sealed secret can't be taken for another's, nor for a provider's API key.
 */
const sealedFor = (destinationId: string) => `destination ${destinationId}`;

/** Seals a destination's secret with the key secret, for the database. */
export function sealSecret(keySecret: string, destinationId: string, secret: string): string {
	return sealKey(keySecret, sealedFor(destinationId), secret);
}

/**
 * Opens a destination's sealed secret with the key secret, and gives the
 * secret, or undefined where it can't be read, as when the key secret has
 * changed or is missing.
 */
export function openSecret(
	keySecret: string | undefined,
	destinationId: string,
	sealed: string
): string | undefined {
	return openKey(keySecret, sealedFor(destinationId), sealed);
}

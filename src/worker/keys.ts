// The providers' API keys: each from `.env` or, entered in Settings, from
// the database, sealed with the key secret, `AI_VISIBILITY_KEY_SECRET`, so
// that a copy of the database alone gives no key away. A key in `.env` wins.
// A stored key is opened when a call is made, not when the worker starts, so
// that a key saved in Settings is used from the next call.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

/** The environment variable that holds the key secret. */
export const keySecretVariable = 'AI_VISIBILITY_KEY_SECRET';

/** The fewest characters a key secret may have. */
const shortestSecret = 32;

/**
 * Where the API keys come from beside the database: the environment, with
 * the key of each provider in `.env`, and the key secret, if one is set.
 */
export interface KeySource {
	/** The environment, with each provider's key as `AI_VISIBILITY_<PROVIDER>_API_KEY`. */
	env: Record<string, string | undefined>;
	/** The key secret, or undefined where none is set. */
	secret: string | undefined;
}

/**
 * The keys' source in the environment. A key secret shorter than 32
 * characters is refused, so that the app and the worker refuse to start with
 * one. An empty one, as Compose gives a variable not set, is none.
 */
export function keySourceFrom(env: Record<string, string | undefined>): KeySource {
	const secret = env[keySecretVariable] || undefined;
	if (secret !== undefined && secret.length < shortestSecret) {
		throw new Error(
			`The key secret, ${keySecretVariable}, has ${secret.length} characters, and needs at least ${shortestSecret}, such as from \`openssl rand -base64 32\`.`
		);
	}
	return { env, secret };
}

// A sealed key is `v1:` and, in base64, the salt that the key it is encrypted
// under was derived with, the initialisation vector, the authentication tag
// and the encrypted key. The provider is authenticated with it, so that one
// provider's key can't be taken for another's.
const version = 'v1:';
const saltLength = 16;
const ivLength = 12;
const tagLength = 16;

/** Seals a provider's API key with the key secret, for the database. */
export function sealKey(secret: string, provider: string, key: string): string {
	const salt = randomBytes(saltLength);
	const iv = randomBytes(ivLength);
	const cipher = createCipheriv('aes-256-gcm', keyFrom(secret, salt), iv, {
		authTagLength: tagLength
	});
	cipher.setAAD(Buffer.from(provider));
	const encrypted = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
	return version + Buffer.concat([salt, iv, cipher.getAuthTag(), encrypted]).toString('base64');
}

/**
 * Opens a provider's sealed API key with the key secret, and gives the key,
 * or undefined where it can't be read, as when the secret has changed or is
 * missing.
 */
export function openKey(
	secret: string | undefined,
	provider: string,
	sealed: string
): string | undefined {
	if (secret === undefined || !sealed.startsWith(version)) return undefined;
	const bytes = Buffer.from(sealed.slice(version.length), 'base64');
	if (bytes.length <= saltLength + ivLength + tagLength) return undefined;
	const salt = bytes.subarray(0, saltLength);
	const iv = bytes.subarray(saltLength, saltLength + ivLength);
	const tag = bytes.subarray(saltLength + ivLength, saltLength + ivLength + tagLength);
	const encrypted = bytes.subarray(saltLength + ivLength + tagLength);
	try {
		const decipher = createDecipheriv('aes-256-gcm', keyFrom(secret, salt), iv, {
			authTagLength: tagLength
		});
		decipher.setAAD(Buffer.from(provider));
		decipher.setAuthTag(tag);
		return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
	} catch {
		return undefined;
	}
}

/** The key that a key is encrypted under: 256 bits, derived from the key secret and the salt with HKDF. */
function keyFrom(secret: string, salt: Buffer): Buffer {
	return Buffer.from(hkdfSync('sha256', secret, salt, 'AI Visibility API key', 32));
}

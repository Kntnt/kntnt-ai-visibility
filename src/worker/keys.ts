// The providers' API keys: each from `.env` or, entered in Settings, from
// the database, sealed with the key secret, `AI_VISIBILITY_KEY_SECRET`, so
// that a copy of the database alone gives no key away. A key in `.env` wins.
// A stored key is opened when a call is made, not when the worker starts, so
// that a key saved in Settings is used from the next call.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { Executor } from '#lib/server/db/index.ts';
import { providerSetting } from '#lib/server/db/schema.ts';
import { keySecretMistake, keySecretVariable } from '#lib/server/env.ts';
import { keyVariable, ownFailure, type Failure } from './providers.ts';
import { lastFour } from '#lib/api-keys.ts';

export { keySecretVariable };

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
 * characters is refused, as the check of the environment refuses it before
 * the app, the worker or a command starts. An empty one, as Compose gives a
 * variable not set, is none.
 */
export function keySourceFrom(env: Record<string, string | undefined>): KeySource {
	const secret = env[keySecretVariable] || undefined;
	const mistake = keySecretMistake(secret);
	if (mistake) throw new Error(mistake);
	return { env, secret };
}

/** A key entered in Settings, as the database holds it. */
export interface StoredKey {
	sealed: string;
	lastFour: string;
	savedAt: Date;
}

/**
 * Where a provider's key comes from, as its card in Settings says: `.env`,
 * which wins; a key entered in Settings, by its last four characters and
 * when it was saved, which can't be read where the key secret has changed or
 * is missing; or nowhere.
 */
export type KeyStatus =
	| { from: 'env' }
	| { from: 'settings'; lastFour: string; savedAt: Date; readable: boolean }
	| { from: 'none' };

/** Whether a provider has a key that a call can be made with: one in `.env`, or a stored one that can be read. */
export function hasUsableKey(status: KeyStatus): boolean {
	return status.from === 'env' || (status.from === 'settings' && status.readable);
}

/**
 * The key a call to a provider is made with: the one in `.env`, else the one
 * stored, opened, or none, which the provider's adapter fails the call for;
 * or the failure of a stored key that can't be read.
 */
export type CallKey = { ok: true; apiKey: string | undefined } | { ok: false; failure: Failure };

/** Why a call fails whose stored key can't be read. */
const unreadable: Failure = ownFailure({ failure: 'unreadable-key' }, { retryable: false });

/** The key in `.env` of a provider, if any. */
export function keyInEnv(source: KeySource, provider: string): string | undefined {
	return source.env[keyVariable(provider)] || undefined;
}

/** The status of a provider's key, from `.env` or the key stored, if any. */
export function keyStatusOf(
	source: KeySource,
	provider: string,
	stored: StoredKey | null
): KeyStatus {
	if (keyInEnv(source, provider)) return { from: 'env' };
	if (!stored) return { from: 'none' };
	const { lastFour, savedAt } = stored;
	const readable = openKey(source.secret, provider, stored.sealed) !== undefined;
	return { from: 'settings', lastFour, savedAt, readable };
}

/** The key that a call to a provider is made with, from `.env` or the key stored, if any. */
export function keyForCall(source: KeySource, provider: string, stored: StoredKey | null): CallKey {
	const inEnv = keyInEnv(source, provider);
	if (inEnv) return { ok: true, apiKey: inEnv };
	if (!stored) return { ok: true, apiKey: undefined };
	const apiKey = openKey(source.secret, provider, stored.sealed);
	return apiKey === undefined ? { ok: false, failure: unreadable } : { ok: true, apiKey };
}

/** The columns of a provider's setting that hold its key, to select for `storedKeyOf`. */
export const storedColumns = {
	sealed: providerSetting.sealedApiKey,
	lastFour: providerSetting.apiKeyLastFour,
	savedAt: providerSetting.apiKeySavedAt
};

/** The key stored in the columns of a provider's setting, if any. */
export function storedKeyOf(columns: {
	sealed: string | null;
	lastFour: string | null;
	savedAt: Date | null;
}): StoredKey | null {
	const { sealed, lastFour, savedAt } = columns;
	return sealed === null || lastFour === null || savedAt === null
		? null
		: { sealed, lastFour, savedAt };
}

/**
 * The status of the key of each of the providers named, such as those the
 * tool can ask, for the organisation, by the settings' name for each.
 */
export async function readKeyStatus(
	db: Executor,
	organisationId: string,
	source: KeySource,
	providers: string[]
): Promise<Record<string, KeyStatus>> {
	const rows = await db
		.select({ provider: providerSetting.provider, ...storedColumns })
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, organisationId));
	return Object.fromEntries(
		providers.map((provider) => {
			const row = rows.find((r) => r.provider === provider);
			return [provider, keyStatusOf(source, provider, row ? storedKeyOf(row) : null)];
		})
	);
}

/** The key that a call to the organisation's provider is made with, looked up now. */
export async function lookUpKey(
	db: Executor,
	organisationId: string,
	provider: string,
	source: KeySource
): Promise<CallKey> {
	const [row] = await db
		.select(storedColumns)
		.from(providerSetting)
		.where(
			and(
				eq(providerSetting.organisationId, organisationId),
				eq(providerSetting.provider, provider)
			)
		);
	return keyForCall(source, provider, row ? storedKeyOf(row) : null);
}

/**
 * Those of the organisation's providers, of the keys given by the settings'
 * name for each provider, whose stored key is the one given, as the key
 * secret opens it.
 */
export async function providersWithKeyStored(
	db: Executor,
	organisationId: string,
	source: KeySource,
	keys: Record<string, string>
): Promise<Set<string>> {
	if (Object.keys(keys).length === 0) return new Set();
	const rows = await db
		.select({ provider: providerSetting.provider, ...storedColumns })
		.from(providerSetting)
		.where(eq(providerSetting.organisationId, organisationId));
	return new Set(
		rows
			.filter(({ provider, ...columns }) => {
				const key = storedKeyOf(columns);
				return (
					provider in keys &&
					key !== null &&
					openKey(source.secret, provider, key.sealed) === keys[provider]
				);
			})
			.map(({ provider }) => provider)
	);
}

/**
 * Stores the keys entered for the organisation's providers, by the settings'
 * name for each, sealed with the key secret, with their last four characters
 * and when they were saved, in place of any stored before.
 */
export async function storeKeys(
	tx: Executor,
	organisationId: string,
	at: Date,
	keys: Record<string, string>,
	secret: string
): Promise<void> {
	for (const [provider, key] of Object.entries(keys)) {
		await tx
			.update(providerSetting)
			.set({
				sealedApiKey: sealKey(secret, provider, key),
				apiKeyLastFour: lastFour(key),
				apiKeySavedAt: at
			})
			.where(
				and(
					eq(providerSetting.organisationId, organisationId),
					eq(providerSetting.provider, provider)
				)
			);
	}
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

import { describe, expect, it } from 'vitest';
import { hasUsableKey, keySourceFrom, keyStatusOf, openKey, sealKey } from './keys.ts';

// The API keys entered in Settings, sealed with the key secret: encrypted
// with AES-256-GCM, under a key derived from the secret with HKDF.

const secret = 'a key secret of at least 32 characters';
const otherSecret = 'another key secret, also long enough';
const key = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz-0123';

describe('a key sealed with the key secret', () => {
	const sealed = sealKey(secret, 'claude', key);

	it.each([
		{ opening: 'with the secret it was sealed with', secret, provider: 'claude', gives: key },
		{ opening: 'with another secret', secret: otherSecret, provider: 'claude', gives: undefined },
		{ opening: 'with no secret', secret: undefined, provider: 'claude', gives: undefined },
		{ opening: 'as another provider’s key', secret, provider: 'chatgpt', gives: undefined }
	])('opened $opening gives $gives', ({ secret, provider, gives }) => {
		expect(openKey(secret, provider, sealed)).toBe(gives);
	});

	it.each([
		{ sealed: '', is: 'nothing' },
		{ sealed: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz-0123', is: 'a key never sealed' },
		{ sealed: 'v1:', is: 'a version and nothing sealed' },
		{ sealed: `v2${sealed.slice(2)}`, is: 'of a version unknown' },
		{ sealed: sealed.slice(0, -4), is: 'cut short' },
		{
			sealed: `${sealed.slice(0, 20)}${sealed[20] === 'A' ? 'B' : 'A'}${sealed.slice(21)}`,
			is: 'changed in one character'
		}
	])('can’t be read when it is $is', ({ sealed }) => {
		expect(openKey(secret, 'claude', sealed)).toBeUndefined();
	});

	it('holds no part of the key, and differs each time the key is sealed', () => {
		const again = sealKey(secret, 'claude', key);

		expect(sealed).not.toContain(key.slice(-8));
		expect(sealed).not.toContain(Buffer.from(key).toString('base64').slice(0, 12));
		expect(again).not.toBe(sealed);
		expect(openKey(secret, 'claude', again)).toBe(key);
	});

	it.each([
		{ key: 'k', is: 'one character' },
		{ key: 'AIzaSy-ÅÄÖ-🔑-'.repeat(20), is: 'long, and not ASCII' }
	])('opens to the key when it is $is', ({ key }) => {
		expect(openKey(secret, 'gemini', sealKey(secret, 'gemini', key))).toBe(key);
	});
});

describe('the key secret, as the environment gives it', () => {
	it.each([
		{ given: undefined, is: 'not set', secret: undefined },
		{ given: '', is: 'empty, as Compose gives one not set', secret: undefined },
		{ given: 'x'.repeat(32), is: '32 characters', secret: 'x'.repeat(32) }
	])('is taken when it is $is', ({ given, secret }) => {
		const env = { AI_VISIBILITY_KEY_SECRET: given, AI_VISIBILITY_CLAUDE_API_KEY: 'in-env' };

		expect(keySourceFrom(env)).toEqual({ env, secret });
	});

	it('is refused when it is shorter than 32 characters', () => {
		expect(() => keySourceFrom({ AI_VISIBILITY_KEY_SECRET: 'x'.repeat(31) })).toThrow(
			'The key secret, AI_VISIBILITY_KEY_SECRET, has 31 characters, and needs at least 32, such as from `openssl rand -base64 32`.'
		);
	});
});

describe('a provider’s key', () => {
	const savedAt = new Date('2027-01-05T09:30:00Z');
	const stored = { sealed: sealKey(secret, 'claude', key), lastFour: '0123', savedAt };
	const inEnv = { AI_VISIBILITY_CLAUDE_API_KEY: 'sk-ant-in-env' };

	it.each([
		{
			held: 'in .env and stored',
			env: inEnv,
			secret,
			stored,
			status: { from: 'env' },
			usable: true
		},
		{
			held: 'stored, with its secret',
			env: {},
			secret,
			stored,
			status: { from: 'settings', lastFour: '0123', savedAt, readable: true },
			usable: true
		},
		{
			held: 'stored, with another secret',
			env: {},
			secret: otherSecret,
			stored,
			status: { from: 'settings', lastFour: '0123', savedAt, readable: false },
			usable: false
		},
		{
			held: 'stored, with no secret',
			env: {},
			secret: undefined,
			stored,
			status: { from: 'settings', lastFour: '0123', savedAt, readable: false },
			usable: false
		},
		{ held: 'nowhere', env: {}, secret, stored: null, status: { from: 'none' }, usable: false }
	])('held $held is usable: $usable', ({ env, secret, stored, status, usable }) => {
		const found = keyStatusOf({ env, secret }, 'claude', stored);

		expect(found).toEqual(status);
		expect(hasUsableKey(found)).toBe(usable);
	});
});

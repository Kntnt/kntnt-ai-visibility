import { Webhook } from 'standardwebhooks';
import { describe, expect, it } from 'vitest';
import { makeSecret, openSecret, sealSecret } from './secret.ts';

// A destination's secret, which the tool makes as Standard Webhooks makes
// one, and stores sealed with the key secret, as an API key entered in
// Settings is.

const keySecret = 'a key secret of at least 32 characters';
const destination = '6f1c2a4e-3b5d-4c7e-9f10-2a3b4c5d6e7f';

describe('a new secret', () => {
	it('is whsec_ and 32 random bytes in base64, which Standard Webhooks signs with', () => {
		const secret = makeSecret();

		expect(secret).toMatch(/^whsec_[A-Za-z0-9+/]{43}=$/);
		expect(Buffer.from(secret.slice('whsec_'.length), 'base64')).toHaveLength(32);
		expect(new Webhook(secret).sign('msg_1', new Date(), '{}')).toMatch(/^v1,/);
	});

	it('is another each time', () => {
		expect(makeSecret()).not.toBe(makeSecret());
	});
});

describe('a secret sealed with the key secret', () => {
	const secret = makeSecret();
	const sealed = sealSecret(keySecret, destination, secret);

	it('holds no part of the secret', () => {
		expect(sealed).not.toContain(secret.slice(6, 20));
	});

	it.each([
		{ opening: 'with the key secret, for its destination', keySecret, destination, opens: true },
		{
			opening: 'with another key secret',
			keySecret: 'another key secret, also long enough',
			destination,
			opens: false
		},
		{ opening: 'with no key secret', keySecret: undefined, destination, opens: false },
		{
			opening: 'as another destination’s',
			keySecret,
			destination: '00000000-0000-4000-8000-000000000000',
			opens: false
		},
		{ opening: 'as a provider’s API key', keySecret, destination: 'claude', opens: false }
	])('opened $opening, gives the secret: $opens', ({ keySecret, destination, opens }) => {
		expect(openSecret(keySecret, destination, sealed)).toBe(opens ? secret : undefined);
	});
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startReceiver, type Receiver } from '#test/receiver.ts';
import { makeSecret } from './secret.ts';
import { send, type Delivery } from './send.ts';

// A delivery, sent to a destination as every delivery is, the test delivery
// too: checked against the address, signed with the secret by Standard
// Webhooks, POSTed, with no redirect followed, and given up after a while.
// The fake receiver stands in for the receiver at the destination, on the
// machine's own loopback address, which private destinations allow.

let receiver: Receiver;
beforeEach(async () => (receiver = await startReceiver()));
afterEach(() => receiver.stop());

const secret = makeSecret();
const delivery: Delivery = {
	id: '0b8f7c5e-2d1a-4e3b-9c8d-7e6f5a4b3c2d',
	body: JSON.stringify({
		version: 1,
		kind: 'test',
		organisation: {
			slug: 'example',
			name: 'Example Ltd',
			timeZone: 'Europe/London',
			measurementStart: null
		}
	})
};
const allowed = { allowPrivate: true };

describe('a delivery that the receiver takes', () => {
	it('is POSTed as JSON, by the tool’s user agent, signed by Standard Webhooks with the secret, and gives the status', async () => {
		const sent = await send({ address: `${receiver.url}/deliveries`, secret }, delivery, allowed);

		expect(sent).toMatchObject({ delivered: true, status: 204 });
		expect(sent.took).toBeGreaterThan(0);
		expect(receiver.received).toMatchObject([
			{
				method: 'POST',
				path: '/deliveries',
				headers: {
					'content-type': 'application/json',
					'user-agent': 'Konzilo-AI-Visibility',
					'webhook-id': delivery.id
				}
			}
		]);
		expect(receiver.received[0].body).toBe(delivery.body);
		expect(receiver.deliveries(secret)).toEqual([
			{ id: delivery.id, body: JSON.parse(delivery.body) as unknown }
		]);
	});

	it('keeps its id when it is sent again, and is signed anew', async () => {
		await send({ address: receiver.url, secret }, delivery, allowed);
		await send({ address: receiver.url, secret }, delivery, allowed);

		expect(receiver.deliveries(secret).map(({ id }) => id)).toEqual([delivery.id, delivery.id]);
	});

	it('is signed with no other secret', async () => {
		await send({ address: receiver.url, secret }, delivery, allowed);

		expect(() => receiver.deliveries(makeSecret())).toThrow('No matching signature found');
	});

	it.each([200, 201, 202, 204, 299])(
		'is delivered when the receiver answers %i',
		async (status) => {
			receiver.answerWith({ status });

			expect(await send({ address: receiver.url, secret }, delivery, allowed)).toMatchObject({
				delivered: true,
				status
			});
		}
	);

	it('goes to the address that the check found for its host', async () => {
		const port = new URL(receiver.url).port;
		const resolve = () => Promise.resolve([{ address: '127.0.0.1', family: 4 as const }]);

		const sent = await send({ address: `http://receiver.invalid:${port}/in`, secret }, delivery, {
			allowPrivate: true,
			resolve
		});

		expect(sent).toMatchObject({ delivered: true });
		expect(receiver.received[0].headers.host).toBe(`receiver.invalid:${port}`);
	});
});

describe('a delivery that fails', () => {
	it.each([400, 401, 404, 410, 429, 500, 502, 503])(
		'fails with the status, when the receiver answers %i',
		async (status) => {
			receiver.answerWith({ status, body: 'What lies behind the address' });

			const sent = await send({ address: receiver.url, secret }, delivery, allowed);

			expect(sent).toMatchObject({ delivered: false, failure: { failure: 'status', status } });
			expect(JSON.stringify(sent)).not.toContain('behind');
		}
	);

	it.each([301, 302, 303, 307, 308])(
		'follows no redirect, and fails with the status %i',
		async (status) => {
			const elsewhere = await startReceiver();
			receiver.answerWith({ status, location: `${elsewhere.url}/elsewhere` });

			const sent = await send({ address: receiver.url, secret }, delivery, allowed);

			expect(sent).toMatchObject({ delivered: false, failure: { failure: 'status', status } });
			expect(elsewhere.received).toEqual([]);
			await elsewhere.stop();
		}
	);

	it('gives up when the receiver doesn’t answer in time', async () => {
		receiver.answerWith('no answer');

		const sent = await send({ address: receiver.url, secret }, delivery, {
			...allowed,
			timeout: 300
		});

		expect(sent).toMatchObject({ delivered: false, failure: { failure: 'timeout' } });
		expect(sent.took).toBeGreaterThanOrEqual(290);
		expect(sent.took).toBeLessThan(5000);
	});

	it('fails with the network’s error when the receiver hangs up', async () => {
		receiver.answerWith('hang up');

		expect(await send({ address: receiver.url, secret }, delivery, allowed)).toMatchObject({
			delivered: false,
			failure: { failure: 'network', error: 'ECONNRESET' }
		});
	});

	it('fails with the network’s error when nothing listens at the address', async () => {
		await receiver.stop();

		expect(await send({ address: receiver.url, secret }, delivery, allowed)).toMatchObject({
			delivered: false,
			failure: { failure: 'network', error: 'ECONNREFUSED' }
		});
		receiver = await startReceiver();
	});

	it.each([
		{ address: () => receiver.url, allowPrivate: false, problem: 'not https' },
		{ address: () => 'https://127.0.0.1/', allowPrivate: false, problem: 'private' },
		{
			address: () => receiver.url.replace('//', '//someone:password@'),
			allowPrivate: true,
			problem: 'credentials'
		}
	])(
		'is not sent when its address no longer passes the check, as $problem',
		async ({ address, allowPrivate, problem }) => {
			const sent = await send({ address: address(), secret }, delivery, { allowPrivate });

			expect(sent).toMatchObject({ delivered: false, failure: { failure: 'address', problem } });
			expect(receiver.received).toEqual([]);
		}
	);

	it('is not sent when the destination’s secret can’t be read', async () => {
		const sent = await send({ address: receiver.url, secret: undefined }, delivery, allowed);

		expect(sent).toMatchObject({ delivered: false, failure: { failure: 'secret' } });
		expect(receiver.received).toEqual([]);
	});
});

import { eq } from 'drizzle-orm';
import { Webhook } from 'standardwebhooks';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import * as tables from '#lib/server/db/schema.ts';
import {
	changeDestination,
	deliveryWarning,
	listDestinations,
	makeNewSecret,
	switchDestination
} from '#lib/server/destinations.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { connectDestination, type Connecting } from '#test/deliveries.ts';
import { startReceiver, type Receiver, type ReceiverAnswer } from '#test/receiver.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';

// What happens when a receiver fails, as the receiver at a destination, and
// Destinations, see it: the same delivery is tried again after pauses that
// grow, and nothing else is sent meanwhile, so that the days come in order,
// none skipped, once the receiver works again. The worker runs in the test's
// process on the test's clock, with fake providers, and the fake receiver
// stands in for the receiver, on the machine's own loopback address, which
// the tests' workers allow.

const keySecret = 'a key secret of at least 32 characters, for the failures';

let collection: Collection;
let receiver: Receiver;

beforeEach(async () => {
	// A Monday, before the day's run in London, which is on UTC in winter.
	collection = await startCollection({
		now: '2027-01-04T05:00:00Z',
		env: { AI_VISIBILITY_KEY_SECRET: keySecret }
	});
	receiver = await startReceiver();
	await collection.importSettings(
		settingsFile({}, provider('claude'), question('Which firm is best?'))
	);
});
// The worker first, so that it sends nothing more, and then the receiver,
// which fails the test where a body it took doesn't match the JSON Schema of
// a delivery.
afterEach(async () => {
	await collection.stop();
	await receiver.stop();
});

/** Connects a destination at the test's fake receiver, as Destinations adds one, and gives its id and secret. */
function connect(connecting: Omit<Connecting, 'at'>) {
	return connectDestination(collection, keySecret, { at: receiver, ...connecting });
}

/** Sets the clock to the time, given in UTC, and lets the worker plan, as it does every minute, and work every job that is due. */
async function at(time: string): Promise<void> {
	await collection.clock.setTime(time);
	await collection.plan();
	await collection.work();
}

/** The deliveries the receiver has taken, each checked against the secret: why each was sent, its day, and its id. */
function deliveries(secret: string): { delivered: string; id: string }[] {
	return receiver.deliveries(secret).map(({ id, body }) => {
		const { kind, day } = body as { kind: string; day: string };
		return { delivered: `${kind} ${day}`, id };
	});
}

/** The id of the organisation, Example Ltd. */
async function organisationId(): Promise<string> {
	const [{ id }] = await collection.database.db
		.select({ id: tables.organisation.id })
		.from(tables.organisation)
		.where(eq(tables.organisation.slug, 'example'));
	return id;
}

/** The organisation's destinations, as Destinations shows them at the clock's time, by name. */
async function shown() {
	const listed = await listDestinations(
		collection.database.db,
		await organisationId(),
		keySecret,
		new Date(collection.clock.now())
	);
	return Object.fromEntries(listed.map((destination) => [destination.name, destination]));
}

/** Switches the destination off or on, as Destinations does. */
async function switched(id: string, on: boolean): Promise<void> {
	await switchDestination(collection.database.db, {
		organisationId: await organisationId(),
		by: { id: 'user', name: 'Ada Lovelace' },
		at: new Date(collection.clock.now()),
		id,
		on
	});
}

describe('a delivery that its receiver refuses', () => {
	it('is tried again, with the same id, after 1, 2, 4… minutes, never more than an hour apart, and nothing later goes meanwhile', async () => {
		const { secret } = await connect({ firstDay: '2027-01-03' });
		receiver.answerWith({ status: 500 });

		// Wednesday: Sunday, Monday and Tuesday are complete.
		await at('2027-01-06T10:00:00Z');
		expect(deliveries(secret).map(({ delivered }) => delivered)).toEqual(['day 2027-01-03']);

		// Each attempt comes once its pause has passed, and not a minute before.
		const attempts = ['10:01', '10:03', '10:07', '10:15', '10:31', '11:03', '12:03', '13:03'];
		let before = '10:00';
		for (const attempt of attempts) {
			const tried = deliveries(secret).length;
			const minuteBefore = new Date(Date.parse(`2027-01-06T${attempt}:00Z`) - 60_000);
			if (minuteBefore.toISOString().slice(11, 16) !== before) {
				await at(minuteBefore.toISOString());
				expect(deliveries(secret), `a minute before ${attempt}`).toHaveLength(tried);
			}
			await at(`2027-01-06T${attempt}:00Z`);
			expect(deliveries(secret), attempt).toHaveLength(tried + 1);
			before = attempt;
		}
		const tried = deliveries(secret);
		expect(new Set(tried.map(({ delivered }) => delivered))).toEqual(new Set(['day 2027-01-03']));
		expect(new Set(tried.map(({ id }) => id)).size).toBe(1);

		// Once the receiver works, the gap fills, in order, at the next attempt.
		receiver.answerWith({ status: 204 });
		await at('2027-01-06T13:30:00Z');
		expect(deliveries(secret)).toHaveLength(9);
		await at('2027-01-06T14:03:00Z');
		expect(
			deliveries(secret)
				.slice(9)
				.map(({ delivered }) => delivered)
		).toEqual(['day 2027-01-03', 'day 2027-01-04', 'day 2027-01-05']);
		expect(deliveries(secret)[9].id).toBe(tried[0].id);
	});
});

describe('a delivery that fails', () => {
	const failing = '2027-01-06T10:00:00Z';

	/** The line that the delivery of the day, of its kind, to Warehouse logs when it fails at its attempt, and why. */
	const logged = (day: string, kind: string, attempt: number, why: string) =>
		`warn deliveries: The delivery of ${day} (${kind}) to Warehouse for example failed at attempt ${attempt}: ${why}.`;

	it.each<[string, ReceiverAnswer, unknown, string]>([
		[
			'refused, with what the receiver says left out',
			{ status: 500, body: 'Behind the address: a stack trace' },
			{ failure: 'status', status: 500 },
			'the receiver answered with the status 500'
		],
		[
			'redirected, which is never followed',
			{ status: 302, location: 'https://elsewhere.example.com/' },
			{ failure: 'status', status: 302 },
			'the receiver answered with the status 302'
		],
		[
			'hung up on',
			'hang up',
			{ failure: 'network', error: 'ECONNRESET' },
			'the network failed with ECONNRESET'
		],
		['never answered', 'no answer', { failure: 'timeout' }, 'the receiver did not answer in time']
	])(
		'when %s shows since when, and the latest error, and logs each attempt, without the secret',
		async (_, answer, error, why) => {
			collection.context.deliveryTimeout = 200;
			const { secret } = await connect({ firstDay: '2027-01-05' });
			receiver.answerWith(answer);

			await at(failing);
			await at('2027-01-06T10:01:00Z');

			expect(deliveries(secret)).toHaveLength(2);
			expect((await shown()).Warehouse).toMatchObject({
				failingSince: new Date(failing),
				latestError: error
			});
			expect(collection.logged).toEqual([
				logged('2027-01-05', 'day', 1, why),
				logged('2027-01-05', 'day', 2, why)
			]);
			expect(collection.logged.join('\n')).not.toContain(secret);
		}
	);

	it('when its receiver can’t be reached shows the network’s error', async () => {
		const gone = await startReceiver();
		await gone.stop();
		await connectDestination(collection, keySecret, { firstDay: '2027-01-05', at: gone });

		await at(failing);

		expect((await shown()).Warehouse).toMatchObject({
			failingSince: new Date(failing),
			latestError: { failure: 'network', error: 'ECONNREFUSED' }
		});
		expect(collection.logged).toEqual([
			logged('2027-01-05', 'day', 1, 'the network failed with ECONNREFUSED')
		]);
	});

	it('when its secret can’t be read, as after the key secret changed, says so, and sends nothing', async () => {
		await connectDestination(collection, 'another key secret of at least 32 characters', {
			firstDay: '2027-01-05',
			at: receiver
		});

		await at(failing);

		expect(receiver.received).toEqual([]);
		expect((await shown()).Warehouse).toMatchObject({
			failingSince: new Date(failing),
			latestError: { failure: 'secret' }
		});
		expect(collection.logged).toEqual([
			logged('2027-01-05', 'day', 1, 'the secret of the destination cannot be read')
		]);
	});

	it('when its address no longer passes the check, as once private addresses are no longer allowed, says why, and sends nothing', async () => {
		await connect({ firstDay: '2027-01-05' });
		collection.context.allowPrivateDestinations = false;
		onTestFinished(() => {
			collection.context.allowPrivateDestinations = true;
		});

		await at(failing);

		// The fake receiver's address is http, which is refused first.
		expect(receiver.received).toEqual([]);
		expect((await shown()).Warehouse).toMatchObject({
			failingSince: new Date(failing),
			latestError: { failure: 'address', problem: 'not https' }
		});
		expect(collection.logged).toEqual([
			logged('2027-01-05', 'day', 1, 'the address no longer passes the check: not https')
		]);
	});

	it('has failed since its first failure, and fails no more once its receiver takes a delivery', async () => {
		await connect({ firstDay: '2027-01-03' });
		receiver.answerWith({ status: 500 });
		await at(failing);
		receiver.answerWith({ status: 503 });
		await at('2027-01-06T10:01:00Z');

		expect((await shown()).Warehouse).toMatchObject({
			failingSince: new Date(failing),
			latestError: { failure: 'status', status: 503 },
			lastDeliveredAt: null
		});

		receiver.answerWith({ status: 204 });
		await at('2027-01-06T10:03:00Z');

		expect((await shown()).Warehouse).toMatchObject({
			failingSince: null,
			latestError: null,
			lastDay: '2027-01-05',
			daysWaiting: 0,
			lastDeliveredAt: new Date('2027-01-06T10:03:00Z')
		});
	});
});

describe('a destination that fails', () => {
	it('switched off waits, and switched on goes on where it stopped, with the delivery it was making', async () => {
		const { id, secret } = await connect({ firstDay: '2027-01-03' });
		receiver.answerWith({ status: 500 });
		await at('2027-01-06T10:00:00Z');
		const [making] = deliveries(secret);

		await switched(id, false);
		receiver.answerWith({ status: 204 });
		await at('2027-01-06T11:00:00Z');
		await at('2027-01-06T12:00:00Z');
		expect(deliveries(secret)).toHaveLength(1);

		await switched(id, true);
		await at('2027-01-06T12:01:00Z');
		expect(deliveries(secret).slice(1)).toEqual([
			making,
			{ delivered: 'day 2027-01-04', id: expect.any(String) as string },
			{ delivered: 'day 2027-01-05', id: expect.any(String) as string }
		]);
	});

	describe('once mended', () => {
		/** What mends the destination: a new address, at another receiver, a new secret, or switching it off and on. */
		type Mend = (id: string, receiver: Receiver) => Promise<{ secret?: string }>;

		/** Changes the destination's name and address, as Destinations does. */
		const changed = async (id: string, name: string, address: string) => {
			await changeDestination(collection.database.db, {
				organisationId: await organisationId(),
				by: { id: 'user', name: 'Ada Lovelace' },
				at: new Date(collection.clock.now()),
				id,
				values: { name, address, getsAnswers: true, getsRevisions: true }
			});
		};

		it.each<[string, Mend]>([
			[
				'by a new address',
				async (id, other) => {
					await changed(id, 'Warehouse', `${other.url}/deliveries`);
					return {};
				}
			],
			[
				'by a new secret',
				async (id) => {
					const made = await makeNewSecret(collection.database.db, {
						organisationId: await organisationId(),
						by: { id: 'user', name: 'Ada Lovelace' },
						at: new Date(collection.clock.now()),
						id,
						keySecret
					});
					if (made.status !== 'made') throw new Error('No new secret was made.');
					return { secret: made.secret };
				}
			],
			[
				'by switching it off and on',
				async (id) => {
					await switched(id, false);
					await switched(id, true);
					return {};
				}
			]
		])('%s is tried again at the next minute, and fails until it succeeds', async (_, mend) => {
			const { id, secret } = await connect({ firstDay: '2027-01-05' });
			receiver.answerWith({ status: 500 });
			for (const time of ['10:00', '10:01', '10:03']) await at(`2027-01-06T${time}:00Z`);
			const [failed] = deliveries(secret);
			const other = await startReceiver();
			onTestFinished(() => other.stop());

			// The next attempt would wait until 10:07.
			await collection.clock.setTime('2027-01-06T10:04:00Z');
			const mended = await mend(id, other);
			receiver.answerWith({ status: 204 });
			expect((await shown()).Warehouse).toMatchObject({
				failingSince: new Date('2027-01-06T10:00:00Z'),
				latestError: { failure: 'status', status: 500 }
			});
			await at('2027-01-06T10:04:00Z');

			// Signed with the new secret where one was made, and at the new address where it moved.
			const [taken] = [...receiver.received.slice(3), ...other.received];
			expect(taken.headers['webhook-id']).toBe(failed.id);
			const webhook = new Webhook(mended.secret ?? secret);
			const headers = taken.headers as Record<string, string>;
			expect(webhook.verify(taken.body, headers)).toMatchObject({ day: '2027-01-05' });
			expect((await shown()).Warehouse).toMatchObject({ failingSince: null, latestError: null });
		});

		it('by a new name alone waits for its pause', async () => {
			const { id, secret } = await connect({ firstDay: '2027-01-05' });
			receiver.answerWith({ status: 500 });
			for (const time of ['10:00', '10:01', '10:03']) await at(`2027-01-06T${time}:00Z`);

			await collection.clock.setTime('2027-01-06T10:04:00Z');
			await changed(id, 'Archive', `${receiver.url}/deliveries`);
			receiver.answerWith({ status: 204 });
			await at('2027-01-06T10:04:00Z');
			expect(deliveries(secret)).toHaveLength(3);

			await at('2027-01-06T10:07:00Z');
			expect(deliveries(secret)).toHaveLength(4);
		});
	});

	it('leaves /health as it is, which is about the collection alone', async () => {
		await at('2027-01-04T06:00:00Z');
		await collection.work();
		const healthy = await collection.health();
		expect(healthy.status).toBe(200);

		const { secret } = await connect({ firstDay: '2027-01-03' });
		receiver.answerWith({ status: 500 });
		for (const time of ['07:00', '07:01', '07:03', '07:07', '07:15', '07:31', '08:03', '09:03']) {
			await at(`2027-01-04T${time}:00Z`);
		}

		expect(deliveries(secret)).toHaveLength(8);
		expect((await shown()).Warehouse.failingSince).toEqual(new Date('2027-01-04T07:00:00Z'));
		expect(await collection.health()).toEqual(healthy);
	});
});

describe('the warning on every page', () => {
	/** The warning, as every page shows it at the clock's time, if any. */
	const warning = async () =>
		deliveryWarning(
			collection.database.db,
			await organisationId(),
			new Date(collection.clock.now())
		);

	it('names each destination switched on that has failed for an hour or more, with since when, until it works again', async () => {
		const { id } = await connect({ firstDay: '2027-01-03' });
		receiver.answerWith({ status: 500 });
		await at('2027-01-06T10:00:00Z');
		// Another, connected later, whose receiver refuses too.
		const other = await startReceiver();
		onTestFinished(() => other.stop());
		other.answerWith({ status: 500 });
		await collection.clock.setTime('2027-01-06T10:30:00Z');
		await connectDestination(collection, keySecret, {
			name: 'Archive',
			firstDay: '2027-01-03',
			at: other
		});
		await at('2027-01-06T10:31:00Z');

		await at('2027-01-06T10:59:00Z');
		expect(await warning()).toBeUndefined();

		await at('2027-01-06T11:00:00Z');
		expect(await warning()).toEqual({
			timeZone: 'Europe/London',
			failing: [{ name: 'Warehouse', since: new Date('2027-01-06T10:00:00Z') }]
		});

		await at('2027-01-06T11:31:00Z');
		expect(await warning()).toEqual({
			timeZone: 'Europe/London',
			failing: [
				{ name: 'Archive', since: new Date('2027-01-06T10:31:00Z') },
				{ name: 'Warehouse', since: new Date('2027-01-06T10:00:00Z') }
			]
		});

		// A destination switched off waits, and fails no more meanwhile.
		await switched(id, false);
		expect((await warning())?.failing).toEqual([
			{ name: 'Archive', since: new Date('2027-01-06T10:31:00Z') }
		]);

		other.answerWith({ status: 204 });
		await at('2027-01-06T12:03:00Z');
		expect(await warning()).toBeUndefined();
	});
});

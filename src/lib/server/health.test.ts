import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { addOrganisation } from '#test/database.ts';
import { failure, stuck } from '#test/fake-provider.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';
import { run } from '../../worker/commands/run.ts';
import { noteWorkerHeartbeat } from '../../worker/planner.ts';
import { connect } from './db/index.ts';
import { health } from './health.ts';
import { createLog } from './log.ts';
import packageJson from '../../../package.json' with { type: 'json' };

describe('/health', () => {
	let collection: Collection;

	// A Monday. Europe/London is on UTC in winter.
	beforeEach(async () => (collection = await startCollection({ now: '2027-01-04T00:00:00Z' })));
	afterEach(() => collection.stop());

	/** Sets the clock and lets the worker plan and make the calls that are due. */
	async function at(time: string) {
		await collection.clock.setTime(time);
		await collection.plan();
		await collection.work();
	}

	/**
	 * Sets the clock and lets the worker note its heartbeat, as it does each
	 * minute before it plans, but make no run, as when its planning fails.
	 */
	async function aliveAt(time: string) {
		await collection.clock.setTime(time);
		await noteWorkerHeartbeat(collection.context);
	}

	it('responds with 200 when the organisation’s run for the day has been made and its calls succeeded', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		await at('2027-01-04T06:00:00Z');

		expect(await collection.health()).toEqual({ status: 200, text: 'The collection is running.' });
	});

	it('responds with 503 when an organisation’s time of day has passed and there is no scheduled run for the day, naming it only in the log', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		await aliveAt('2027-01-04T07:00:00Z');

		expect(await collection.health()).toEqual({
			status: 503,
			text: 'The day’s scheduled run is missing for 1 organisation.'
		});
		expect(collection.logged).toEqual([
			'warn health: The scheduled run of example for 2027-01-04, due at 06:00 in Europe/London, is missing.'
		]);
	});

	describe('looks at the worker’s heartbeat, which the planner notes each minute before it plans', () => {
		it('and responds with 503 when it is older than 5 minutes, and 200 once the worker plans again', async () => {
			await collection.importSettings(
				settingsFile({}, provider('claude'), question('Which firm is best?'))
			);
			await at('2027-01-04T06:00:00Z');

			// The worker stops after it has made the day's run.
			await collection.clock.setTime('2027-01-04T06:05:00Z');
			expect((await collection.health()).status).toBe(200);
			await collection.clock.setTime('2027-01-04T06:05:01Z');
			expect(await collection.health()).toEqual({
				status: 503,
				text: 'The worker has done nothing for 5 minutes.'
			});
			expect(collection.logged).toContain(
				'warn health: The worker last began to plan at 2027-01-04 06:00 UTC, more than 5 minutes ago.'
			);

			await at('2027-01-04T07:00:00Z');
			expect(await collection.health()).toEqual({
				status: 200,
				text: 'The collection is running.'
			});
		});

		it('and responds with 503 when the worker has never planned while the installation has a schedule, and 200 while it has none', async () => {
			// A fresh installation, whose worker has never run.
			expect(await collection.health()).toEqual({
				status: 200,
				text: 'The collection is running.'
			});

			await collection.importSettings(
				settingsFile({}, provider('claude'), question('Which firm is best?'))
			);
			expect(await collection.health()).toEqual({
				status: 503,
				text: 'The worker has done nothing for 5 minutes.'
			});
			expect(collection.logged).toEqual([
				'warn health: The worker has never begun to plan, while the installation has a schedule.'
			]);
		});

		it('and responds with 503 when it is older than 5 minutes while the installation has no schedule', async () => {
			await collection.plan();

			await collection.clock.setTime('2027-01-04T00:05:01Z');
			expect(await collection.health()).toEqual({
				status: 503,
				text: 'The worker has done nothing for 5 minutes.'
			});
		});
	});

	it('names no release, in its body or its headers, whether it responds with 200 or 503', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		/** The response at the clock's time: its status, and its headers and body as text. */
		async function response() {
			const response = await health({
				db: collection.database.db,
				clock: collection.clock,
				env: {},
				log: createLog({ clock: collection.clock, write: () => {} })
			});
			const text = [...response.headers, await response.text()].join('\n');
			return { status: response.status, text };
		}

		// Before the day's run is due, and after it, which the worker, down
		// since, never made.
		await aliveAt('2027-01-04T05:00:00Z');
		const responses = [await response()];
		await collection.clock.setTime('2027-01-04T07:00:00Z');
		responses.push(await response());

		expect(responses.map(({ status }) => status)).toEqual([200, 503]);
		for (const { text } of responses) {
			expect(text).not.toContain(packageJson.version);
			expect(text).not.toContain('Konzilo AI Visibility');
		}
	});

	it('gives the worker ten minutes to make the run once its time of day has come', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);

		// Ten minutes after midnight, the day's time of day has not come yet.
		for (const time of ['00:09', '05:59', '06:00', '06:09']) {
			await aliveAt(`2027-01-04T${time}:59Z`);
			expect((await collection.health()).status).toBe(200);
		}
		await aliveAt('2027-01-04T06:10:00Z');
		expect((await collection.health()).status).toBe(503);
	});

	describe('looks at the latest day whose run is due', () => {
		it('so that a run due late in the day is still missing after midnight', async () => {
			await collection.importSettings(
				settingsFile({ timeOfDay: '23:55' }, provider('claude'), question('Who is up late?'))
			);
			await aliveAt('2027-01-05T00:04:59Z');
			expect((await collection.health()).status).toBe(200);

			for (const time of ['2027-01-05T00:05:00Z', '2027-01-05T23:59:00Z']) {
				await aliveAt(time);
				collection.logged.length = 0;
				expect(await collection.health()).toEqual({
					status: 503,
					text: 'The day’s scheduled run is missing for 1 organisation.'
				});
				expect(collection.logged).toEqual([
					'warn health: The scheduled run of example for 2027-01-04, due at 23:55 in Europe/London, is missing.'
				]);
			}
		});

		it('until the next day’s run is due, and then that one', async () => {
			await collection.importSettings(
				settingsFile({ timeOfDay: '06:00' }, provider('claude'), question('Which firm is best?'))
			);
			await at('2027-01-04T06:00:00Z');

			// The worker makes no run from then on.
			await aliveAt('2027-01-05T06:09:59Z');
			expect((await collection.health()).status).toBe(200);
			await aliveAt('2027-01-06T06:09:59Z');
			expect((await collection.health()).status).toBe(503);
			expect(collection.logged).toEqual([
				'warn health: The scheduled run of example for 2027-01-05, due at 06:00 in Europe/London, is missing.'
			]);
		});

		it('but not at a day before the organisation’s schedule was imported', async () => {
			await collection.clock.setTime('2027-01-04T03:00:00Z');
			await collection.importSettings(
				settingsFile({ timeOfDay: '06:00' }, provider('claude'), question('Which firm is best?'))
			);

			await aliveAt('2027-01-04T05:59:00Z');
			expect((await collection.health()).status).toBe(200);
		});
	});

	describe('looks at the share of failed calls in each organisation’s latest scheduled run', () => {
		/** Ten questions, each asked of Claude every day at 06:00 in London. */
		const tenQuestions = settingsFile(
			{},
			provider('claude'),
			...texts(10).map((text) => question(text))
		);

		beforeEach(() => collection.importSettings(tenQuestions));

		it('and responds with 503 when it is 10% or more, naming the organisation only in the log', async () => {
			collection.providers.claude.gives(
				'Question 1?',
				failure('The model claude-model is unknown.')
			);
			await at('2027-01-04T06:00:00Z');

			expect(await collection.health()).toEqual({
				status: 503,
				text: '10% or more of the calls failed in the latest scheduled run of 1 organisation.'
			});
			expect(collection.logged).toContain(
				'warn health: 1 of 10 calls (10%) failed in the latest scheduled run of example, for 2027-01-04.'
			);
		});

		it('against the threshold that AI_VISIBILITY_HEALTH_THRESHOLD sets, in per cent', async () => {
			for (const text of ['Question 1?', 'Question 2?']) {
				collection.providers.claude.gives(text, failure('The model claude-model is unknown.'));
			}
			await at('2027-01-04T06:00:00Z');

			const statusWith = async (threshold: string) =>
				(await collection.health({ AI_VISIBILITY_HEALTH_THRESHOLD: threshold })).status;
			// 2 of 10 calls, 20%, failed.
			expect(await statusWith('25')).toBe(200);
			expect(await statusWith('20.5')).toBe(200);
			expect(await statusWith('20')).toBe(503);
			expect((await collection.health({ AI_VISIBILITY_HEALTH_THRESHOLD: '15' })).text).toBe(
				'15% or more of the calls failed in the latest scheduled run of 1 organisation.'
			);
		});

		it('with 10% as the threshold when AI_VISIBILITY_HEALTH_THRESHOLD is empty', async () => {
			collection.providers.claude.gives(
				'Question 1?',
				failure('The model claude-model is unknown.')
			);
			await at('2027-01-04T06:00:00Z');

			expect((await collection.health({ AI_VISIBILITY_HEALTH_THRESHOLD: '' })).text).toBe(
				'10% or more of the calls failed in the latest scheduled run of 1 organisation.'
			);
		});

		it.each(['ten', '10%', '0', '-5', '101'])(
			'and responds with 503 when AI_VISIBILITY_HEALTH_THRESHOLD is %s, so that a mistake never silences it, and logs the value',
			async (threshold) => {
				await at('2027-01-04T06:00:00Z');
				collection.logged.length = 0;

				expect(await collection.health({ AI_VISIBILITY_HEALTH_THRESHOLD: threshold })).toEqual({
					status: 503,
					text: 'AI_VISIBILITY_HEALTH_THRESHOLD must be a number of per cent over 0 and at most 100, such as 10.'
				});
				expect(collection.logged).toEqual([
					`warn health: AI_VISIBILITY_HEALTH_THRESHOLD is "${threshold}"; it needs a number of per cent over 0 and at most 100, such as 10.`
				]);
			}
		);

		it('and not at runs by hand, nor at an earlier day’s run once the day’s is made', async () => {
			collection.providers.claude.gives(
				'Question 1?',
				failure('The model claude-model is unknown.')
			);
			await at('2027-01-04T06:00:00Z');

			// Until the day's run is made, the latest is the day before's.
			await at('2027-01-05T05:00:00Z');
			expect((await collection.health()).status).toBe(503);

			await at('2027-01-05T06:00:00Z');
			expect((await collection.health()).status).toBe(200);

			for (const text of texts(10)) {
				collection.providers.claude.gives(text, failure('The model claude-model is unknown.'));
			}
			await collection.command(run);
			await collection.work();
			expect((await collection.health()).status).toBe(200);
		});

		describe('where a call still being tried two hours after its run started has failed', () => {
			/** The attempts of the question that Claude has been asked. */
			const attemptsOf = (text: string) =>
				collection.providers.claude.asked.filter(({ question }) => question === text).length;

			it('as one waiting for another attempt then, until it answers', async () => {
				collection.providers.claude.gives(
					'Question 1?',
					...[1, 2, 3, 4, 5].map((n) => failure(`Overloaded ${n}.`, { retryable: true }))
				);
				await at('2027-01-04T06:00:00Z');
				expect((await collection.health()).status).toBe(200);

				// The attempts come 8, 16, 32 and 60 minutes after each one before.
				for (const time of ['06:08:00', '06:24:00', '06:56:00', '07:56:00', '07:59:59']) {
					await at(`2027-01-04T${time}Z`);
					expect((await collection.health()).status).toBe(200);
				}
				await at('2027-01-04T08:00:00Z');
				expect(await collection.health()).toEqual({
					status: 503,
					text: '10% or more of the calls failed in the latest scheduled run of 1 organisation.'
				});
				expect(collection.logged).toContain(
					'warn health: 1 of 10 calls (10%) failed in the latest scheduled run of example, for 2027-01-04, counting 1 still being tried 2 hours after the run started.'
				);

				// The sixth attempt answers.
				await at('2027-01-04T08:56:00Z');
				expect(attemptsOf('Question 1?')).toBe(6);
				expect((await collection.health()).status).toBe(200);
			});

			it('as one whose attempt is being made again then', async () => {
				collection.providers.claude.gives(
					'Question 1?',
					...[1, 2, 3, 4].map((n) => failure(`Overloaded ${n}.`, { retryable: true })),
					stuck()
				);
				for (const time of ['06:00', '06:08', '06:24', '06:56']) {
					await at(`2027-01-04T${time}:00Z`);
				}

				// The fifth attempt, at 07:56, takes a while.
				await collection.clock.setTime('2027-01-04T07:56:00Z');
				const working = collection.work();
				await vi.waitFor(() => expect(attemptsOf('Question 1?')).toBe(5));
				await aliveAt('2027-01-04T08:00:00Z');
				expect((await collection.health()).status).toBe(503);

				collection.providers.claude.release();
				await working;
				expect((await collection.health()).status).toBe(200);
			});

			it('but not one still waiting for its first attempt then', async () => {
				// The calls wait in their provider's queue, which the worker has not got to.
				await collection.clock.setTime('2027-01-04T06:00:00Z');
				await collection.plan();
				await collection.clock.setTime('2027-01-04T08:00:00Z');
				await collection.plan();

				expect(attemptsOf('Question 1?')).toBe(0);
				expect(await collection.health()).toEqual({
					status: 200,
					text: 'The collection is running.'
				});
			});
		});
	});

	describe('looks at the analysis of each organisation’s answers', () => {
		beforeEach(async () => {
			await collection.importSettings(
				settingsFile({}, provider('claude'), question('Which firm is best?'))
			);
			await collection.breakAnalysis();
		});

		it('and responds with 503 when it has failed for an hour, naming the organisation only in the log', async () => {
			await at('2027-01-04T06:00:00Z');

			// The planner starts the analysis each minute, and it fails each time.
			await at('2027-01-04T06:59:59Z');
			expect((await collection.health()).status).toBe(200);
			await at('2027-01-04T07:00:00Z');
			expect(await collection.health()).toEqual({
				status: 503,
				text: 'The analysis has failed for an hour.'
			});
			expect(collection.logged).toContain(
				'warn health: The analysis of the answers for example has failed since 2027-01-04 06:00 (Europe/London): refused by the test'
			);
		});

		it('from when it began to fail since a batch of the answers last succeeded', async () => {
			await at('2027-01-04T06:00:00Z');
			await collection.mendAnalysis();
			await at('2027-01-04T06:30:00Z');

			// It fails again from the answers of a run by hand.
			await collection.breakAnalysis();
			await collection.clock.setTime('2027-01-04T06:45:00Z');
			await collection.command(run);
			await collection.work();

			await at('2027-01-04T07:44:59Z');
			expect((await collection.health()).status).toBe(200);
			await at('2027-01-04T07:45:00Z');
			expect((await collection.health()).text).toBe('The analysis has failed for an hour.');
		});
	});

	it('looks at every organisation, each in its own time zone, and gives every reason', async () => {
		await collection.importSettings(
			settingsFile({ slug: 'london' }, provider('claude'), question('Who is best in London?'))
		);
		// Midnight in New York, so that no run of an earlier day is due there.
		// An installation from before 0.3.0 may hold several organisations.
		await collection.clock.setTime('2027-01-04T05:00:00Z');
		await addOrganisation(collection.database.db, 'new-york');
		await collection.importSettings(
			settingsFile(
				{ slug: 'new-york', timeZone: 'America/New_York' },
				provider('claude'),
				question('Who is best in New York?')
			)
		);
		collection.providers.claude.gives('Who is best in London?', failure('Overloaded.'));

		// London's run is made and fails; New York's is due at 11:00 in UTC.
		await at('2027-01-04T06:00:00Z');
		expect(await collection.health()).toEqual({
			status: 503,
			text: '10% or more of the calls failed in the latest scheduled run of 1 organisation.'
		});

		// The worker is down from then on.
		await collection.clock.setTime('2027-01-04T11:10:00Z');
		expect((await collection.health()).text).toBe(
			'The worker has done nothing for 5 minutes.\n' +
				'The day’s scheduled run is missing for 1 organisation.\n' +
				'10% or more of the calls failed in the latest scheduled run of 1 organisation.'
		);

		await collection.clock.setTime('2027-01-05T11:10:00Z');
		collection.logged.length = 0;
		expect((await collection.health()).text).toBe(
			'The worker has done nothing for 5 minutes.\n' +
				'The day’s scheduled run is missing for 2 organisations.\n' +
				'10% or more of the calls failed in the latest scheduled run of 1 organisation.'
		);
		expect(collection.logged.sort()).toEqual([
			'warn health: 1 of 1 calls (100%) failed in the latest scheduled run of london, for 2027-01-04.',
			'warn health: The scheduled run of london for 2027-01-05, due at 06:00 in Europe/London, is missing.',
			'warn health: The scheduled run of new-york for 2027-01-05, due at 06:00 in America/New_York, is missing.',
			'warn health: The worker last began to plan at 2027-01-04 06:00 UTC, more than 5 minutes ago.'
		]);
	});

	it('responds with 503 when the database cannot be reached, and logs why', async () => {
		// Nothing listens on port 1.
		const unreachable = connect('postgres://postgres:password@127.0.0.1:1/postgres');
		const logged: string[] = [];
		try {
			const response = await health({
				db: unreachable,
				clock: collection.clock,
				env: {},
				log: createLog({ clock: collection.clock, write: (line) => logged.push(line) })
			});

			expect(response.status).toBe(503);
			expect(await response.text()).toBe('The database cannot be reached.');
			expect(logged).toEqual([
				expect.stringMatching(/^error health: The database cannot be reached: .*ECONNREFUSED/)
			]);
		} finally {
			await unreachable.$client.end();
		}
	});

	describe('gives the worker the same ten minutes after an import that makes the run due at once', () => {
		/** The status /health answers at each of the times, given in UTC on the day. */
		async function statusAt(...times: string[]) {
			const statuses = [];
			for (const time of times) {
				await aliveAt(`2027-01-04T${time}Z`);
				statuses.push((await collection.health()).status);
			}
			return statuses;
		}

		it('for a new organisation', async () => {
			await collection.clock.setTime('2027-01-04T14:00:00Z');
			await collection.importSettings(settingsFile({ timeOfDay: '06:00' }, provider('claude')));

			expect(await statusAt('14:09:59', '14:10:00')).toEqual([200, 503]);
		});

		it('for an earlier time of day', async () => {
			await collection.importSettings(settingsFile({ timeOfDay: '18:00' }, provider('claude')));
			await collection.clock.setTime('2027-01-04T14:00:00Z');
			await collection.importSettings(settingsFile({ timeOfDay: '06:00' }, provider('claude')));

			expect(await statusAt('14:09:59', '14:10:00')).toEqual([200, 503]);
		});
	});
});

const texts = (n: number) => Array.from({ length: n }, (_, i) => `Question ${i + 1}?`);

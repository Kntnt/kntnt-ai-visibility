import { and, between, eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { addOrganisation } from '#test/database.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';
import { run } from './commands/run.ts';

describe('the schedule', () => {
	let collection: Collection;

	// A Monday. Europe/London is on UTC in winter.
	beforeEach(async () => (collection = await startCollection({ now: '2027-01-04T00:00:00Z' })));
	afterEach(() => collection.stop());

	/** Sets the clock and lets the worker plan, as it does every minute. */
	async function at(time: string) {
		await collection.clock.setTime(time);
		await collection.plan();
	}

	describe('starts an organisation’s scheduled run', () => {
		it('once its time of day has come in the organisation’s time zone', async () => {
			await collection.importSettings(
				settingsFile({ timeOfDay: '06:00' }, provider('claude'), question('Which firm is best?'))
			);

			await at('2027-01-04T05:59:00Z');
			expect(await scheduledRuns()).toEqual([]);

			await at('2027-01-04T06:00:00Z');
			expect(await scheduledRuns()).toEqual([
				{
					organisation: 'example',
					day: '2027-01-04',
					startedAt: new Date('2027-01-04T06:00:00Z'),
					status: 'running'
				}
			]);
		});

		it('once a day, however often the worker plans', async () => {
			await collection.importSettings(
				settingsFile({ timeOfDay: '06:00' }, provider('claude'), question('Which firm is best?'))
			);

			for (const time of ['06:00', '06:05', '06:10', '12:00', '23:59']) {
				await at(`2027-01-04T${time}:00Z`);
				await collection.work();
			}
			await at('2027-01-05T06:00:00Z');
			await at('2027-01-05T06:05:00Z');

			expect((await scheduledRuns()).map((r) => [r.day, r.startedAt])).toEqual([
				['2027-01-04', new Date('2027-01-04T06:00:00Z')],
				['2027-01-05', new Date('2027-01-05T06:00:00Z')]
			]);
			expect(collection.providers.claude.asked).toHaveLength(1);
		});

		it('beside the runs started by hand, which neither replace nor stop it', async () => {
			await collection.importSettings(
				settingsFile({ timeOfDay: '06:00' }, provider('claude'), question('Which firm is best?'))
			);

			await collection.clock.setTime('2027-01-04T05:00:00Z');
			await collection.command(run);
			await collection.work();
			await at('2027-01-04T06:00:00Z');
			await collection.command(run);
			await collection.work();

			expect(await scheduledRuns()).toEqual([
				expect.objectContaining({ day: '2027-01-04', status: 'complete' })
			]);
			expect(collection.providers.claude.asked).toHaveLength(3);
		});
	});

	// An installation from before 0.3.0 may hold several organisations, and the
	// worker goes on with all of them until it is split.
	describe('at each organisation’s own time of day', () => {
		/** Plans at each of the times, given in UTC, on each of the days. */
		async function planOn(days: string[], times: string[]) {
			for (const day of days) for (const time of times) await at(`${day}T${time}:00Z`);
		}

		/** Plans a minute before each of the times, given in UTC, and at it. */
		async function planAround(times: string[]) {
			for (const time of times) {
				await at(new Date(Date.parse(time) - 60_000).toISOString());
				await at(time);
			}
		}

		/** When each organisation's scheduled runs started, in UTC. */
		async function started() {
			const runs = await scheduledRuns();
			return runs.map((r) => `${r.organisation} ${r.day} ${r.startedAt.toISOString()}`);
		}

		it('in its own time zone', async () => {
			await collection.importSettings(settingsFile({ slug: 'london', timeZone: 'Europe/London' }));
			await addOrganisation(collection.database.db, 'new-york');
			await collection.importSettings(
				settingsFile({ slug: 'new-york', timeZone: 'America/New_York' })
			);
			await addOrganisation(collection.database.db, 'auckland');
			await collection.importSettings(
				settingsFile({ slug: 'auckland', timeZone: 'Pacific/Auckland' })
			);

			await planAround(['2027-01-04T06:00:00Z', '2027-01-04T11:00:00Z', '2027-01-04T17:00:00Z']);

			expect(await started()).toEqual([
				// When planning began, at 05:59 in UTC, it was 18:59 on 4 January in
				// Auckland, so its run for that day was due at once.
				'auckland 2027-01-04 2027-01-04T05:59:00.000Z',
				'london 2027-01-04 2027-01-04T06:00:00.000Z',
				'new-york 2027-01-04 2027-01-04T11:00:00.000Z',
				// 06:00 on 5 January in Auckland is 17:00 on 4 January in UTC.
				'auckland 2027-01-05 2027-01-04T17:00:00.000Z'
			]);
		});

		it('across a change to or from summer time', async () => {
			await collection.importSettings(settingsFile({ slug: 'london', timeZone: 'Europe/London' }));
			await addOrganisation(collection.database.db, 'new-york');
			await collection.importSettings(
				settingsFile({ slug: 'new-york', timeZone: 'America/New_York' })
			);

			// 06:00 in London and in New York, in UTC. Summer time runs from 14 March
			// to 7 November 2027 in New York, and from 28 March to 31 October in London.
			const sixOClock = [
				['2027-03-13', '06:00', '11:00'],
				['2027-03-15', '06:00', '10:00'],
				['2027-03-29', '05:00', '10:00'],
				['2027-11-01', '06:00', '10:00'],
				['2027-11-08', '06:00', '11:00']
			].map(([day, london, newYork]) => ({
				day,
				london: `${day}T${london}:00.000Z`,
				newYork: `${day}T${newYork}:00.000Z`
			}));

			await planAround(sixOClock.flatMap((t) => [t.london, t.newYork]));

			expect(await started()).toEqual(
				sixOClock.flatMap((t) => [`london ${t.day} ${t.london}`, `new-york ${t.day} ${t.newYork}`])
			);
		});

		it('also when summer time skips or repeats it', async () => {
			// In London, 01:30 is skipped on 28 March 2027 and comes twice on 31 October.
			await collection.importSettings(settingsFile({ slug: 'london', timeOfDay: '01:30' }));

			await planOn(['2027-03-28'], ['00:59', '01:00']);
			await planOn(['2027-10-31'], ['00:29', '00:30', '01:29', '01:30']);

			expect(await started()).toEqual([
				'london 2027-03-28 2027-03-28T01:00:00.000Z',
				'london 2027-10-31 2027-10-31T00:30:00.000Z'
			]);
		});
	});

	it('plans and runs the scheduled runs of every organisation, where the installation holds several, from before 0.3.0', async () => {
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
		await addOrganisation(collection.database.db, 'demo');
		await collection.importSettings(
			settingsFile({ slug: 'demo', name: 'Demo Ltd' }, provider('claude'), question('Who is best?'))
		);

		await at('2027-01-04T06:00:00Z');
		await collection.work();

		expect(await scheduledRuns()).toEqual(
			['demo', 'example'].map((organisation) => ({
				organisation,
				day: '2027-01-04',
				startedAt: new Date('2027-01-04T06:00:00Z'),
				status: 'complete'
			}))
		);
		expect(collection.providers.claude.asked.map((a) => a.question).sort()).toEqual([
			'Which firm is best?',
			'Who is best?'
		]);
	});

	describe('after the worker was down at the time of day', () => {
		beforeEach(async () => {
			await collection.importSettings(
				settingsFile({ timeOfDay: '06:00' }, provider('claude'), question('Which firm is best?'))
			);
			await at('2027-01-04T05:55:00Z');
		});

		it('starts the run when the worker is back later the same day', async () => {
			await at('2027-01-04T14:20:00Z');

			expect(await scheduledRuns()).toEqual([
				expect.objectContaining({
					day: '2027-01-04',
					startedAt: new Date('2027-01-04T14:20:00Z')
				})
			]);
		});

		it('never makes up a day that has passed', async () => {
			await at('2027-01-05T05:55:00Z');
			expect(await scheduledRuns()).toEqual([]);

			await at('2027-01-05T06:00:00Z');
			await collection.work();

			expect((await scheduledRuns()).map((r) => r.day)).toEqual(['2027-01-05']);
			expect(collection.providers.claude.asked).toHaveLength(1);
		});
	});

	describe('lets the worker plan by itself', () => {
		/** When the scheduled run started, after the clock ran from one time to another with the worker on. */
		async function startedWhenRunning(from: string, to: string) {
			await collection.clock.setTime(from);
			await collection.clock.tick(Date.parse(to) - Date.parse(from));
			await collection.work();
			return (await scheduledRuns()).map((r) => r.startedAt);
		}

		beforeEach(() =>
			collection.importSettings(
				settingsFile({ timeOfDay: '06:00' }, provider('claude'), question('Which firm is best?'))
			)
		);

		it('every minute', async () => {
			const [started] = await startedWhenRunning('2027-01-04T05:58:30Z', '2027-01-04T06:03:00Z');

			expect(started.getTime()).toBeGreaterThanOrEqual(Date.parse('2027-01-04T06:00:00Z'));
			expect(started.getTime()).toBeLessThan(Date.parse('2027-01-04T06:01:00Z'));
		});

		it('often enough to start a run due in the day’s last minute, on that day', async () => {
			await collection.importSettings(
				settingsFile({ timeOfDay: '23:59' }, provider('claude'), question('Who is up late?'))
			);

			const [started] = await startedWhenRunning('2027-01-04T23:57:00Z', '2027-01-05T00:01:00Z');

			expect(started.getTime()).toBeGreaterThanOrEqual(Date.parse('2027-01-04T23:59:00Z'));
			expect((await scheduledRuns()).map((r) => r.day)).toEqual(['2027-01-04']);
		});

		it('at once when it is back after being down', async () => {
			expect(await startedWhenRunning('2027-01-04T05:50:00Z', '2027-01-04T05:51:00Z')).toEqual([]);

			// Down from 05:51 to 14:22, past the time of day.
			const [started] = await startedWhenRunning('2027-01-04T14:22:00Z', '2027-01-04T14:23:00Z');

			expect(started.getTime()).toBeGreaterThanOrEqual(Date.parse('2027-01-04T14:22:00Z'));
			expect(started.getTime()).toBeLessThanOrEqual(Date.parse('2027-01-04T14:23:00Z'));
		});
	});

	describe('asks each question on days of the week of its own', () => {
		const texts = (n: number) => Array.from({ length: n }, (_, i) => `Question ${i + 1}?`);

		/**
		 * Runs the schedule for the week from a Monday, by default 4 January 2027,
		 * and returns the days of the week each question was asked on.
		 */
		async function askedInAWeek(monday = '2027-01-04') {
			for (let i = 0; i < 7; i++) {
				const day = new Date(Date.parse(monday) + i * 86_400_000).toISOString().slice(0, 10);
				await at(`${day}T06:00:00Z`);
				await collection.work();
			}
			return askedOn(monday);
		}

		// With 10 questions, as few as can be on the busiest day is 10 × N / 7, rounded up.
		it.each([
			[1, 2],
			[2, 3],
			[3, 5],
			[4, 6],
			[5, 8],
			[6, 9],
			[7, 10]
		])(
			'on %i of the seven days, spaced as evenly as they allow, with %i of 10 questions on the busiest day',
			async (timesAWeek, busiest) => {
				await collection.importSettings(
					settingsFile({ timesAWeek }, provider('claude'), ...texts(10).map((t) => question(t)))
				);

				const asked = await askedInAWeek();

				expect([...asked.keys()].sort()).toEqual(texts(10).sort());
				for (const days of asked.values()) {
					expect(days).toHaveLength(timesAWeek);
					expect(evenlySpaced(days)).toBe(true);
				}
				expect(Math.max(...questionsADay(asked))).toBe(busiest);
			}
		);

		it('and keeps them, putting a new question on the days with the fewest', async () => {
			const questions = texts(3).map((t) => question(t));
			await collection.importSettings(
				settingsFile({ timesAWeek: 2 }, provider('claude'), ...questions)
			);
			const before = await askedInAWeek('2027-01-04');
			// Six asks over seven days leave one day free.
			const free = questionsADay(before).indexOf(0);
			expect(questionsADay(before).filter((n) => n === 0)).toHaveLength(1);

			// It comes first by its text, so that it would take another's days if
			// the days were all worked out again.
			await collection.importSettings(
				settingsFile(
					{ timesAWeek: 2 },
					provider('claude'),
					question('A new question?'),
					...questions
				)
			);
			const after = await askedInAWeek('2027-01-11');

			for (const text of texts(3)) expect(after.get(text)).toEqual(before.get(text));
			const added = after.get('A new question?')!;
			expect(added).toHaveLength(2);
			expect(added).toContain(free);
			expect(evenlySpaced(added)).toBe(true);
		});

		it('of every provider switched on in the same run, and only while it is active', async () => {
			const active = texts(7);
			const file = (...more: string[]) =>
				settingsFile(
					{ timesAWeek: 1 },
					provider('claude'),
					provider('chatgpt'),
					provider('gemini', { switched_on: 'false' }),
					...active.map((t) => question(t)),
					question('A paused question?', 'paused = true'),
					...more
				);
			await collection.importSettings(file(question('An archived question?')));
			await collection.importSettings(file());

			await askedInAWeek();

			const calls = await scheduledCalls();
			expect([...new Set(calls.map((c) => c.question))].sort()).toEqual(active.sort());
			for (const text of active) {
				expect(calls.filter((c) => c.question === text).map((c) => c.provider)).toEqual([
					'chatgpt',
					'claude'
				]);
				expect(new Set(calls.filter((c) => c.question === text).map((c) => c.run)).size).toBe(1);
			}
		});

		it('and works them all out again when the times a week change', async () => {
			const questions = texts(7).map((t) => question(t));
			await collection.importSettings(
				settingsFile({ timesAWeek: 2 }, provider('claude'), ...questions)
			);
			await askedInAWeek('2027-01-04');

			await collection.importSettings(
				settingsFile({ timesAWeek: 3 }, provider('claude'), ...questions)
			);
			const asked = await askedInAWeek('2027-01-11');

			expect(asked.size).toBe(7);
			for (const days of asked.values()) {
				expect(days).toHaveLength(3);
				expect(evenlySpaced(days)).toBe(true);
			}
			// 21 asks, 3 a day.
			expect(questionsADay(asked)).toEqual([3, 3, 3, 3, 3, 3, 3]);
		});
	});

	it('lets the database hold at most one scheduled run per organisation and day', async () => {
		await collection.importSettings(settingsFile({}, provider('claude')));
		await at('2027-01-04T06:00:00Z');
		const [made] = await collection.database.db.select().from(tables.run);

		const another = collection.database.db
			.insert(tables.run)
			.values({ ...made, id: undefined, startedAt: new Date('2027-01-04T07:00:00Z') });

		await expect(another).rejects.toMatchObject({ cause: { code: '23505' } });
		const byHand = collection.database.db
			.insert(tables.run)
			.values({ ...made, id: undefined, trigger: 'hand' });
		await expect(byHand).resolves.toBeDefined();
	});

	/** The runs the schedule started, oldest first. */
	async function scheduledRuns() {
		const { organisation, run } = tables;
		return collection.database.db
			.select({
				organisation: organisation.slug,
				day: run.day,
				startedAt: run.startedAt,
				status: run.status
			})
			.from(run)
			.innerJoin(organisation, eq(organisation.id, run.organisationId))
			.where(eq(run.trigger, 'schedule'))
			.orderBy(run.startedAt, organisation.slug);
	}

	/** The calls of the scheduled runs, each with its question and its run. */
	async function scheduledCalls() {
		const { call, question, run } = tables;
		return collection.database.db
			.select({ question: question.text, provider: call.provider, run: run.id })
			.from(call)
			.innerJoin(run, eq(run.id, call.runId))
			.innerJoin(question, eq(question.id, call.questionId))
			.where(eq(run.trigger, 'schedule'))
			.orderBy(question.text, call.provider);
	}

	/**
	 * The days of the week, 0 for Monday, that the schedule asked each question
	 * on, of any provider, in the week from the Monday.
	 */
	async function askedOn(monday: string) {
		const { call, question, run } = tables;
		const sunday = new Date(Date.parse(monday) + 6 * 86_400_000).toISOString().slice(0, 10);
		const calls = await collection.database.db
			.selectDistinct({ question: question.text, day: run.day })
			.from(call)
			.innerJoin(run, eq(run.id, call.runId))
			.innerJoin(question, eq(question.id, call.questionId))
			.where(and(eq(run.trigger, 'schedule'), between(run.day, monday, sunday)));
		const asked = new Map<string, number[]>();
		for (const c of calls) {
			const weekday = (Date.parse(c.day) - Date.parse(monday)) / 86_400_000;
			asked.set(
				c.question,
				[...(asked.get(c.question) ?? []), weekday].sort((a, b) => a - b)
			);
		}
		return asked;
	}
});

/** How many questions are asked on each day of the week, from Monday. */
function questionsADay(asked: Map<string, number[]>): number[] {
	const count = Array<number>(7).fill(0);
	for (const days of asked.values()) for (const day of days) count[day]++;
	return count;
}

/**
 * Whether days of the week, 0 for Monday, are spaced as evenly as seven days
 * allow: the days from one to the next, the next but one, and so on, wrapping
 * around the week, vary by at most one.
 */
function evenlySpaced(days: number[]): boolean {
	for (let step = 1; step < days.length; step++) {
		const spans = days.map((day, i) => (days[(i + step) % days.length] - day + 7) % 7);
		if (Math.max(...spans) - Math.min(...spans) > 1) return false;
	}
	return true;
}

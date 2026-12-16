import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLog, log, type Level } from './log.ts';

/** A log on a clock that the test sets, and the lines it writes, with their levels. */
function testLog(start = '2027-01-04T06:00:00Z') {
	let now = Date.parse(start);
	const written: { line: string; level: Level }[] = [];
	return {
		log: createLog({
			clock: { now: () => now },
			write: (line, level) => written.push({ line, level })
		}),
		written,
		/** The lines written, without their levels. */
		lines: () => written.map(({ line }) => line),
		/** Moves the clock on by so many seconds. */
		after: (seconds: number) => {
			now += seconds * 1000;
		}
	};
}

describe('the log', () => {
	it('writes a line as its level, the part of the tool, a colon and its message', () => {
		const { log, written } = testLog();

		log.info('worker', 'The worker has started.');
		log.warn('deliveries', 'The delivery failed.');
		log.error('planner', 'The runs could not be planned.');

		expect(written).toEqual([
			{ line: 'info worker: The worker has started.', level: 'info' },
			{ line: 'warn deliveries: The delivery failed.', level: 'warn' },
			{ line: 'error planner: The runs could not be planned.', level: 'error' }
		]);
	});

	it('gives the line’s reference in brackets after the part', () => {
		const { log, lines } = testLog();

		log.error('app', 'GET /status failed.', { reference: '7F3A9C2D' });

		expect(lines()).toEqual(['error app [7F3A9C2D]: GET /status failed.']);
	});

	it('begins every line of a message of several with the level, the part and the reference', () => {
		const { log, lines } = testLog();

		log.error('app', 'It failed.\n    at one (a.ts:1:1)\n    at two (b.ts:2:2)', {
			reference: '7F3A9C2D'
		});

		expect(lines()).toEqual([
			'error app [7F3A9C2D]: It failed.\n' +
				'error app [7F3A9C2D]:     at one (a.ts:1:1)\n' +
				'error app [7F3A9C2D]:     at two (b.ts:2:2)'
		]);
	});

	describe('writes a line that repeats', () => {
		it('at most once a minute, and says with the next how many times it repeated', () => {
			const { log, lines, after } = testLog();
			const outage = () => log.error('queue', 'connect ECONNREFUSED 127.0.0.1:5432');

			outage();
			for (let second = 1; second < 60; second++) {
				after(1);
				outage();
			}
			expect(lines()).toEqual(['error queue: connect ECONNREFUSED 127.0.0.1:5432']);

			after(1);
			outage();
			after(30);
			outage();
			expect(lines()).toEqual([
				'error queue: connect ECONNREFUSED 127.0.0.1:5432',
				'error queue: connect ECONNREFUSED 127.0.0.1:5432 (repeated 59 times since it was last logged)'
			]);

			// After a pause, the count is of those since the line before.
			after(3600);
			outage();
			expect(lines().at(-1)).toBe(
				'error queue: connect ECONNREFUSED 127.0.0.1:5432 (repeated 1 time since it was last logged)'
			);
			after(60);
			outage();
			expect(lines().at(-1)).toBe('error queue: connect ECONNREFUSED 127.0.0.1:5432');
		});

		it('for each kind apart: its level, part, message and reference', () => {
			const { log, lines, after } = testLog();

			for (let time = 0; time < 2; time++) {
				log.error('queue', 'connect ECONNREFUSED 127.0.0.1:5432');
				log.warn('queue', 'connect ECONNREFUSED 127.0.0.1:5432');
				log.error('planner', 'connect ECONNREFUSED 127.0.0.1:5432');
				log.error('queue', 'Connection terminated unexpectedly');
				log.error('app', 'GET / failed.', { reference: time === 0 ? 'AAAAAAAA' : 'BBBBBBBB' });
				after(1);
			}

			expect(lines()).toEqual([
				'error queue: connect ECONNREFUSED 127.0.0.1:5432',
				'warn queue: connect ECONNREFUSED 127.0.0.1:5432',
				'error planner: connect ECONNREFUSED 127.0.0.1:5432',
				'error queue: Connection terminated unexpectedly',
				'error app [AAAAAAAA]: GET / failed.',
				'error app [BBBBBBBB]: GET / failed.'
			]);
		});

		it('again when the clock is set back', () => {
			const { log, lines, after } = testLog();

			log.warn('health', 'The worker has done nothing for 5 minutes.');
			after(-3600);
			log.warn('health', 'The worker has done nothing for 5 minutes.');

			expect(lines()).toHaveLength(2);
		});
	});

	describe('of the app, the worker and the commands', () => {
		afterEach(() => vi.restoreAllMocks());

		it('writes info to standard output, and warnings and errors to standard error', () => {
			const out = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
			const err = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);

			log.info('worker', 'A line for the test of the streams.');
			log.warn('worker', 'A warning for the test of the streams.');
			log.error('worker', 'An error for the test of the streams.');

			expect(out.mock.calls).toEqual([['info worker: A line for the test of the streams.\n']]);
			expect(err.mock.calls).toEqual([
				['warn worker: A warning for the test of the streams.\n'],
				['error worker: An error for the test of the streams.\n']
			]);
		});
	});
});

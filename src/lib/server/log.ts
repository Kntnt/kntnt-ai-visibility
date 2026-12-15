// The one log of the app, the worker and the commands, which every line they
// log goes through, for whoever runs the tool. A line is its level, the part
// of the tool, its reference in brackets where it has one, a colon and its
// message, as plain text: `error planner: The runs could not be planned: …`.
// Docker gives each line its time. What a command prints, such as `status`'s
// lines or the file `export` writes, is its output, and no line of the log.
import { systemClock, type Clock } from './clock.ts';
import { count } from './words.ts';

/**
 * How much a line matters: `info` for what goes as it should, such as the
 * worker starting; `warn` for a failure that the tool gets over by itself,
 * such as a delivery that is tried again; `error` for one that it doesn't,
 * or that someone must look into.
 */
export type Level = 'info' | 'warn' | 'error';

/** The part of the tool that a line is about. */
export type Part =
	| 'app'
	| 'worker'
	| 'migrate'
	| 'queue'
	| 'planner'
	| 'calls'
	| 'notes'
	| 'analysis'
	| 'deliveries'
	| 'health'
	| 'downloads';

/** What a line carries beside its message. */
export interface LineOptions {
	/** The reference that the line can be found by, such as the one an error page shows. */
	reference?: string;
}

/**
 * The log. Each line names its part of the tool and says what happened, and
 * for what, such as which run, call, destination or page. It never holds an
 * API key, a destination's secret, a token, a password or the values of a
 * database query: a database error is logged by the driver's own message, as
 * `reasonOf` gives it, never by the query that Drizzle wraps it in.
 *
 * A line that repeats, the same in its level, part, message and reference,
 * such as the database's errors while it is down, is written at most once a
 * minute. The next one written says how many times it repeated meanwhile.
 */
export interface Log {
	info(part: Part, message: string, options?: LineOptions): void;
	warn(part: Part, message: string, options?: LineOptions): void;
	error(part: Part, message: string, options?: LineOptions): void;
}

export interface LogOptions {
	/** The clock that tells whether a minute has passed since a line was last written; by default the system's. */
	clock?: Clock;
	/**
	 * Writes a line, which may run over several lines of text, at its level;
	 * by default `info` to standard output, and `warn` and `error` to standard error.
	 */
	write?: (line: string, level: Level) => void;
}

/** How long a line that repeats waits before it is written again, in milliseconds. */
const repeatPause = 60_000;

/** Makes a log. The app, the worker and the commands use `log`; tests make their own. */
export function createLog({
	clock = systemClock,
	write = toStandardStreams
}: LogOptions = {}): Log {
	/** The lines written within the last minute, or repeated since, by their text: when each was last written, and how many times it has repeated since. */
	const recent = new Map<string, { at: number; repeated: number }>();

	function line(level: Level, part: Part, message: string, { reference }: LineOptions = {}) {
		const prefix = `${level} ${part}${reference ? ` [${reference}]` : ''}: `;
		const text = message
			.split('\n')
			.map((row) => prefix + row)
			.join('\n');
		const now = clock.now();
		forget(now);
		const last = recent.get(text);
		if (last && withinPause(last.at, now)) {
			last.repeated++;
			return;
		}
		const repeated = last?.repeated ?? 0;
		recent.set(text, { at: now, repeated: 0 });
		write(
			repeated > 0
				? `${text} (repeated ${count(repeated, 'time')} since it was last logged)`
				: text,
			level
		);
	}

	/** Forgets the lines written over a minute ago that have not repeated since, so that the log keeps no more than it needs. */
	function forget(now: number) {
		for (const [text, last] of recent) {
			if (last.repeated === 0 && !withinPause(last.at, now)) recent.delete(text);
		}
	}

	return {
		info: (part, message, options) => line('info', part, message, options),
		warn: (part, message, options) => line('warn', part, message, options),
		error: (part, message, options) => line('error', part, message, options)
	};
}

/** Whether the time is less than a minute after the line was written then. A clock set back writes it again. */
function withinPause(written: number, now: number): boolean {
	return now >= written && now - written < repeatPause;
}

function toStandardStreams(line: string, level: Level): void {
	(level === 'info' ? process.stdout : process.stderr).write(`${line}\n`);
}

/** The log of the app, the worker and the commands, to standard output and standard error. */
export const log: Log = createLog();

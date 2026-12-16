import { describe, expect, it } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm';
import { authLogger } from './auth.ts';
import { createLog, type Level } from './log.ts';

// Better Auth's own lines, which go through the log module.

/** Better Auth's logger, on a log whose lines the test reads. */
function testLogger() {
	const written: { line: string; level: Level }[] = [];
	const log = createLog({ write: (line, level) => written.push({ line, level }) });
	return { logger: authLogger(log), written };
}

describe('Better Auth’s logger', () => {
	it('writes Better Auth’s line as the app’s, at its level', () => {
		const { logger, written } = testLogger();

		logger.log?.('warn', 'Rate limit storage is slow');
		logger.log?.('error', 'Invalid origin: https://elsewhere.example');

		expect(written).toEqual([
			{ line: 'warn app: Better Auth: Rate limit storage is slow', level: 'warn' },
			{ line: 'error app: Better Auth: Invalid origin: https://elsewhere.example', level: 'error' }
		]);
	});

	it('gives a database error by its driver’s reason, never by the query or its values', () => {
		const { logger, written } = testLogger();
		const reason = new Error('a fault inside the tool');
		const failed = new DrizzleQueryError(
			'delete from "session" where "token" = $1',
			['the session token'],
			reason
		);

		logger.log?.('error', 'Failed to delete session from database', failed);

		expect(written).toEqual([
			{
				line: 'error app: Better Auth: Failed to delete session from database: a fault inside the tool',
				level: 'error'
			}
		]);
	});

	it('writes no line of debugging, which Better Auth asks only at its lowest level', () => {
		const { logger, written } = testLogger();

		logger.log?.('debug', 'A detail');
		logger.log?.('info', 'Something that went as it should');

		expect(written).toEqual([]);
		expect(logger.level).toBe('warn');
	});
});

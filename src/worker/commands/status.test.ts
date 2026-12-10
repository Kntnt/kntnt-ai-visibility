import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '#test/database.ts';
import { CommandError } from '../command.ts';
import { status } from './status.ts';

describe('status', () => {
	let database: TestDatabase;
	let output: string[];
	const print = (line: string) => output.push(line);

	beforeEach(async () => {
		database = await createTestDatabase();
		output = [];
	});
	afterEach(() => database.drop());

	it('names the organisation it found in the database', async () => {
		await database.db.execute(
			sql`insert into organisation (id, name, slug, created_at)
				values ('org-1', 'Example Ltd', 'example', now())`
		);

		await status({ db: database.db, print }, ['example']);

		expect(output).toEqual(['Organisation: Example Ltd (example)', 'Database: reached']);
	});

	it('refuses an organisation that is not in the database', async () => {
		await expect(status({ db: database.db, print }, ['unknown'])).rejects.toThrow(
			new CommandError('There is no organisation with the slug "unknown".')
		);
	});

	it('asks for the organisation when none is named', async () => {
		await expect(status({ db: database.db, print }, [])).rejects.toThrow(
			new CommandError('Name the organisation, by the slug in its settings file.')
		);
	});
});

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { asc, eq } from 'drizzle-orm';
import { afterEach, describe, expect, inject, it } from 'vitest';
import { changeInWords } from '#lib/change-records.ts';
import { recordedChange, recordedChangeColumns } from '#lib/server/change-records.ts';
import { databaseProblem, migrate } from '#lib/server/db/migrate.ts';
import * as tables from '#lib/server/db/schema.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { createTestDatabaseAt, lastMigrationBut, type TestDatabase } from '#test/database.ts';
import { answer } from '#test/fake-provider.ts';
import { run } from './commands/run.ts';
import { proposedPattern } from './settings/file.ts';
import { readSettings } from './settings/store.ts';

/** The last migration of release 0.2.0. */
const release020 = '0009_long_addresses';

/**
 * What a database of 0.2.0 holds after an import and a run, in its own words:
 * tracked companies, and a provider's and an answer's location.
 */
const filledBy020 = `
	insert into organisation (id, name, slug, created_at, time_zone)
	values ('org-example', 'Example Ltd', 'example', '2027-01-01 00:00', 'Europe/London');
	insert into schedule (organisation_id, times_a_week, time_of_day)
	values ('org-example', 7, '06:00');
	insert into provider_setting (organisation_id, provider, switched_on, model, effort, web_search, location, longest_answer)
	values ('org-example', 'claude', true, 'claude-model', 'medium', true, 'GB', 16000);
	insert into tracked_company (id, organisation_id, name, own, name_variants) values
		('00000000-0000-4000-8000-000000000001', 'org-example', 'Example Ltd', true, '{"Example Ltd"}'),
		('00000000-0000-4000-8000-000000000002', 'org-example', 'Sample Group', false, '{"Sample Group"}');
	insert into domain (id, tracked_company_id, name, pattern)
	values ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'example.com', '${proposedPattern('example.com')}');
	insert into question (id, organisation_id, text, status, days) values
		('00000000-0000-4000-8000-000000000004', 'org-example', 'Which firm is best?', 'active', '{1,2,3,4,5,6,7}'),
		('00000000-0000-4000-8000-000000000008', 'org-example', 'Are there others?', 'deleted', null);
	insert into run (id, organisation_id, day, trigger, started_at, status)
	values ('00000000-0000-4000-8000-000000000005', 'org-example', '2027-01-04', 'hand', '2027-01-04 09:30Z', 'complete');
	insert into call (id, run_id, question_id, provider, status, attempts, started_at, ended_at, input_tokens, output_tokens, searches)
	values ('00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000004',
		'claude', 'done', 1, '2027-01-04 09:30Z', '2027-01-04 09:31Z', 10, 20, 1);
	insert into answer (id, call_id, model_asked_for, model_that_answered, effort, web_search, location, longest_answer,
		asked_at, answered_at, text, source_references, finish_reason, input_tokens, output_tokens, searches, raw_responses)
	values ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000006', 'claude-model', 'claude-model',
		'medium', true, 'GB', 16000, '2027-01-04 09:30Z', '2027-01-04 09:31Z', 'Example Ltd is best.',
		'[{"title": "Example", "url": "https://example.com/"}]', 'stop', 10, 20, 1, '[]');
	insert into hit (answer_id, kind, tracked_company_id, name_variant, domain_id, address) values
		('00000000-0000-4000-8000-000000000007', 'mention', '00000000-0000-4000-8000-000000000001', 'Example Ltd', null, null),
		('00000000-0000-4000-8000-000000000007', 'citation', '00000000-0000-4000-8000-000000000001', null,
			'00000000-0000-4000-8000-000000000003', 'https://example.com/');
	insert into analysis_record (answer_id, rules_version) values ('00000000-0000-4000-8000-000000000007', 5);
	insert into change_record (organisation_id, recorded_at, kind, description) values
		('org-example', '2027-01-04 09:00Z', 'provider',
			'Provider added: claude, switched on, model claude-model, effort medium, web search on, location GB, longest answer 16,000 tokens.'),
		('org-example', '2027-01-04 09:00Z', 'tracked-company',
			'Tracked company added: Example Ltd, the own company, with the name variants "Example Ltd".'),
		('org-example', '2027-01-04 09:00Z', 'tracked-company',
			'Tracked company added: Sample Group, with the name variants "Sample Group".');
`;

/** The last migration of release 0.3.0. */
const release030 = '0012_links';

/**
 * What a database of 0.3.0 holds after imports and a run, in its own words: a
 * question left out of the settings file is deleted, and its change record
 * says so. Its calls, one that gave an answer and one that failed, have no
 * text of their own.
 */
const filledBy030 = `
	insert into organisation (id, name, slug, created_at, time_zone)
	values ('org-example', 'Example Ltd', 'example', '2027-01-01 00:00', 'Europe/London');
	insert into schedule (organisation_id, times_a_week, time_of_day)
	values ('org-example', 7, '06:00');
	insert into provider_setting (organisation_id, provider, switched_on, model, effort, web_search, country, longest_answer, position)
	values ('org-example', 'claude', true, 'claude-model', 'medium', true, 'GB', 16000, 0);
	insert into tracked_brand (id, organisation_id, name, own, name_variants, position)
	values ('00000000-0000-4000-8000-000000000001', 'org-example', 'Example Ltd', true, '{"Example Ltd"}', 0);
	insert into domain (tracked_brand_id, name, pattern) values
		('00000000-0000-4000-8000-000000000001', 'example.org', '^https://example\\.org/'),
		('00000000-0000-4000-8000-000000000001', 'example.com', '^https://example\\.com/');
	insert into question (id, organisation_id, text, status, days, position) values
		('00000000-0000-4000-8000-000000000002', 'org-example', 'Which firm is best?', 'active', '{1,2,3,4,5,6,7}', 0),
		('00000000-0000-4000-8000-000000000003', 'org-example', 'Are there others?', 'deleted', null, 1);
	insert into run (id, organisation_id, day, trigger, started_at, status)
	values ('00000000-0000-4000-8000-000000000004', 'org-example', '2027-01-04', 'hand', '2027-01-04 09:30Z', 'complete');
	insert into call (id, run_id, question_id, provider, status, attempts, started_at, ended_at, input_tokens, output_tokens, searches) values
		('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000003',
			'claude', 'done', 1, '2027-01-04 09:30Z', '2027-01-04 09:31Z', 10, 20, 1),
		('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000002',
			'claude', 'failed', 5, '2027-01-04 11:30Z', '2027-01-04 11:31Z', 0, 0, 0);
	insert into answer (id, call_id, model_asked_for, model_that_answered, effort, web_search, country, longest_answer,
		asked_at, answered_at, text, source_references, finish_reason, input_tokens, output_tokens, searches, raw_responses)
	values ('00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000005', 'claude-model', 'claude-model',
		'medium', true, 'GB', 16000, '2027-01-04 09:30Z', '2027-01-04 09:31Z', 'Example Ltd, and others.',
		'[]', 'stop', 10, 20, 1, '[]');
	insert into change_record (organisation_id, recorded_at, kind, description) values
		('org-example', '2027-01-04 09:00Z', 'question', 'Question added: "Are there others?"'),
		('org-example', '2027-01-05 09:00Z', 'question', 'Question deleted: "Are there others?"');
`;

/** The last migration of release 0.6.0. */
const release060 = '0023_kept_delivery';

/**
 * What a database of 0.6.0 holds after a run by hand whose answer the
 * analysis failed to analyse: the answer, and the analysis's latest error,
 * with no since when it has been failing.
 */
const filledBy060 = `
	insert into organisation (id, name, slug, created_at, time_zone)
	values ('org-example', 'Example Ltd', 'example', '2027-01-01 00:00', 'Europe/London');
	insert into question (id, organisation_id, text, status, days, position)
	values ('00000000-0000-4000-8000-000000000001', 'org-example', 'Which firm is best?', 'active', '{1,2,3,4,5,6,7}', 0);
	insert into run (id, organisation_id, day, trigger, started_at, status)
	values ('00000000-0000-4000-8000-000000000002', 'org-example', '2027-01-04', 'hand', '2027-01-04 09:30Z', 'complete');
	insert into call (id, run_id, question_id, question_text, provider, status, attempts, started_at, ended_at, input_tokens, output_tokens, searches)
	values ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001',
		'Which firm is best?', 'claude', 'done', 1, '2027-01-04 09:30Z', '2027-01-04 09:31Z', 10, 20, 1);
	insert into answer (id, call_id, model_asked_for, model_that_answered, effort, web_search, country, longest_answer,
		asked_at, answered_at, text, source_references, finish_reason, input_tokens, output_tokens, searches, raw_responses)
	values ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000003', 'claude-model', 'claude-model',
		'medium', true, 'GB', 16000, '2027-01-04 09:30Z', '2027-01-04 09:31Z', 'Example Ltd is best.',
		'[{"title": "Example", "url": "https://example.com/"}]', 'stop', 10, 20, 1, '[{"id": "response"}]');
	insert into analysis_failure (organisation_id, failed_at, error)
	values ('org-example', '2027-01-04 09:40Z', 'refused by the database');
`;

/** The last migration of release 0.7.0. */
const release070 = '0024_health';

/** What a database of 0.7.0 holds once its worker has planned: an organisation, and the worker's heartbeat. */
const filledBy070 = `
	insert into organisation (id, name, slug, created_at, time_zone)
	values ('org-example', 'Example Ltd', 'example', '2027-01-01 00:00', 'Europe/London');
	insert into worker_heartbeat (noted_at) values ('2027-01-04 06:00Z');
`;

describe('the migrations', () => {
	let database: TestDatabase | undefined;
	let collection: Collection | undefined;

	afterEach(async () => {
		if (collection) await collection.stop();
		else await database?.drop();
		collection = database = undefined;
	});

	it('upgrade a database of 0.2.0 to brands and countries and to an order of the settings, keeping all it holds, so that the worker collects and analyses with no new import', async () => {
		database = await createTestDatabaseAt(inject('postgresUrl'), release020);
		await database.db.$client.unsafe(filledBy020);

		await migrate(database.url);

		const { db } = database;
		const providerSettings = {
			provider: 'claude',
			switchedOn: true,
			model: 'claude-model',
			effort: 'medium',
			webSearch: true,
			country: 'GB',
			longestAnswer: 16000
		};
		expect(await readSettings(db, 'example')).toEqual({
			organisation: {
				slug: 'example',
				name: 'Example Ltd',
				timeZone: 'Europe/London',
				endings: ['s'],
				measurementStart: null
			},
			schedule: { timesAWeek: 7, timeOfDay: '06:00' },
			providers: [providerSettings],
			groupings: [],
			trackedBrands: [
				{
					name: 'Example Ltd',
					own: true,
					nameVariants: ['Example Ltd'],
					domains: [{ name: 'example.com', pattern: proposedPattern('example.com') }]
				},
				{ name: 'Sample Group', own: false, nameVariants: ['Sample Group'], domains: [] }
			],
			// In the order they were listed in before, by name, with the deleted questions last, now archived.
			questions: [
				{ text: 'Which firm is best?', status: 'active', groups: [] },
				{ text: 'Are there others?', status: 'archived', groups: [] }
			]
		});
		expect(await storedAnswers(db)).toEqual([{ text: 'Example Ltd is best.', country: 'GB' }]);
		expect(await storedHits(db)).toEqual([
			{
				answer: 'Example Ltd is best.',
				brand: 'Example Ltd',
				kind: 'mention',
				nameVariant: 'Example Ltd',
				address: null
			},
			{
				answer: 'Example Ltd is best.',
				brand: 'Example Ltd',
				kind: 'citation',
				nameVariant: null,
				address: 'https://example.com/'
			}
		]);
		// The kind takes the new name, and the description keeps its wording.
		expect(
			await db
				.select({ kind: tables.changeRecord.kind, description: tables.changeRecord.description })
				.from(tables.changeRecord)
				.orderBy(asc(tables.changeRecord.description))
		).toEqual([
			{
				kind: 'provider',
				description:
					'Provider added: claude, switched on, model claude-model, effort medium, web search on, location GB, longest answer 16,000 tokens.'
			},
			{
				kind: 'tracked-brand',
				description:
					'Tracked company added: Example Ltd, the own company, with the name variants "Example Ltd".'
			},
			{
				kind: 'tracked-brand',
				description: 'Tracked company added: Sample Group, with the name variants "Sample Group".'
			}
		]);

		// Before the time of day of the scheduled run, so that planning starts none.
		collection = await startCollection({ now: '2027-01-05T05:00:00Z', database });
		collection.providers.claude.gives(
			'Which firm is best?',
			answer({ text: 'Sample Group, or Example Ltd.' })
		);
		await collection.command(run);
		await collection.work();

		expect(collection.providers.claude.asked).toEqual([
			{ question: 'Which firm is best?', settings: providerSettings }
		]);
		expect(await storedAnswers(db)).toEqual([
			{ text: 'Example Ltd is best.', country: 'GB' },
			{ text: 'Sample Group, or Example Ltd.', country: 'GB' }
		]);
		expect(
			(await storedHits(db)).filter((h) => h.answer === 'Sample Group, or Example Ltd.')
		).toEqual([
			{
				answer: 'Sample Group, or Example Ltd.',
				brand: 'Example Ltd',
				kind: 'mention',
				nameVariant: 'Example Ltd',
				address: null
			},
			{
				answer: 'Sample Group, or Example Ltd.',
				brand: 'Sample Group',
				kind: 'mention',
				nameVariant: 'Sample Group',
				address: null
			}
		]);
		expect(collection.logged).toEqual([]);
	});

	it('upgrade a database of 0.3.0 with its deleted questions archived and the text of its question in every call, keeping their answers, the change records in their words, shown as before, and the domains in their order by name', async () => {
		database = await createTestDatabaseAt(inject('postgresUrl'), release030);
		await database.db.$client.unsafe(filledBy030);

		await migrate(database.url);

		const { db } = database;
		expect(
			(await readSettings(db, 'example'))?.trackedBrands[0].domains.map((d) => d.name)
		).toEqual(['example.com', 'example.org']);
		expect((await readSettings(db, 'example'))?.questions).toEqual([
			{ text: 'Which firm is best?', status: 'active', groups: [] },
			{ text: 'Are there others?', status: 'archived', groups: [] }
		]);
		// No question could be corrected before, so each call asked its question's text today.
		expect(
			await db
				.select({ question: tables.question.text, asked: tables.call.questionText })
				.from(tables.call)
				.innerJoin(tables.question, eq(tables.question.id, tables.call.questionId))
				.orderBy(asc(tables.call.id))
		).toEqual([
			{ question: 'Are there others?', asked: 'Are there others?' },
			{ question: 'Which firm is best?', asked: 'Which firm is best?' }
		]);
		expect(
			await db
				.select({ question: tables.question.text, answer: tables.answer.text })
				.from(tables.answer)
				.innerJoin(tables.call, eq(tables.call.id, tables.answer.callId))
				.innerJoin(tables.question, eq(tables.question.id, tables.call.questionId))
		).toEqual([{ question: 'Are there others?', answer: 'Example Ltd, and others.' }]);
		expect(
			await db
				.select({ kind: tables.changeRecord.kind, description: tables.changeRecord.description })
				.from(tables.changeRecord)
				.orderBy(asc(tables.changeRecord.recordedAt))
		).toEqual([
			{ kind: 'question', description: 'Question added: "Are there others?"' },
			{ kind: 'question', description: 'Question deleted: "Are there others?"' }
		]);
		// They hold no data and say nothing of who made them, and are shown in
		// their English words in either language.
		const records = await db
			.select({ ...recordedChangeColumns, madeBy: tables.changeRecord.madeBy })
			.from(tables.changeRecord)
			.orderBy(asc(tables.changeRecord.recordedAt));
		expect(
			records.map((r) => ({
				change: r.change,
				madeBy: r.madeBy,
				en: changeInWords(recordedChange(r), 'en'),
				sv: changeInWords(recordedChange(r), 'sv')
			}))
		).toEqual([
			{
				change: null,
				madeBy: null,
				en: 'Question added: "Are there others?"',
				sv: 'Question added: "Are there others?"'
			},
			{
				change: null,
				madeBy: null,
				en: 'Question deleted: "Are there others?"',
				sv: 'Question deleted: "Are there others?"'
			}
		]);
	});

	it('upgrade a database of 0.6.0 with the analysis failing since its latest error and no heartbeat of the worker yet, keeping the answers as they were, which the database still refuses to change or remove', async () => {
		database = await createTestDatabaseAt(inject('postgresUrl'), release060);
		await database.db.$client.unsafe(filledBy060);
		const answersBefore = await everyAnswer(database);
		expect(answersBefore).toHaveLength(1);

		await migrate(database.url);

		const { db } = database;
		expect(await db.select().from(tables.analysisFailure)).toEqual([
			{
				organisationId: 'org-example',
				failedAt: new Date('2027-01-04T09:40:00Z'),
				error: 'refused by the database',
				failingSince: new Date('2027-01-04T09:40:00Z')
			}
		]);
		expect(await db.select().from(tables.workerHeartbeat)).toEqual([]);
		expect(await everyAnswer(database)).toEqual(answersBefore);
		await expect(db.update(tables.answer).set({ text: 'Another answer.' })).rejects.toMatchObject({
			cause: {
				code: '23001',
				message:
					'An answer cannot be changed once it is stored (answer 00000000-0000-4000-8000-000000000004).'
			}
		});
		await expect(db.delete(tables.answer)).rejects.toMatchObject({
			cause: { code: '23001', message: 'An answer cannot be removed once it is stored.' }
		});
		expect(await everyAnswer(database)).toEqual(answersBefore);
	});

	it('upgrade a database of 0.7.0 with no latest release learnt yet, keeping the worker’s heartbeat, so that the worker asks GitHub when it first plans', async () => {
		database = await createTestDatabaseAt(inject('postgresUrl'), release070);
		await database.db.$client.unsafe(filledBy070);

		await migrate(database.url);

		const { db } = database;
		expect(await db.select().from(tables.latestRelease)).toEqual([]);
		expect(await db.select().from(tables.workerHeartbeat)).toEqual([
			{ id: true, notedAt: new Date('2027-01-04T06:00:00Z') }
		]);

		const asked: string[] = [];
		collection = await startCollection({
			now: '2027-01-04T06:01:00Z',
			database,
			checkForReleases: true,
			gitHubFetch: (address) => {
				asked.push(new Request(address).url);
				return Promise.resolve(Response.json({ tag_name: 'v99.0.0' }));
			}
		});
		await collection.plan();
		await collection.work();
		expect(asked).toEqual([
			'https://api.github.com/repos/konzilo/konzilo-ai-visibility/releases/latest'
		]);
		expect(await db.select({ tag: tables.latestRelease.tag }).from(tables.latestRelease)).toEqual([
			{ tag: 'v99.0.0' }
		]);
	});
});

describe('migrate, as the migrate service runs it', () => {
	let database: TestDatabase | undefined;

	afterEach(async () => {
		await database?.drop();
		database = undefined;
	});

	it('applies the migrations that the database lacks, says so and exits with 0', async () => {
		database = await createTestDatabaseAt(inject('postgresUrl'), await lastMigrationBut(1));

		const { output, code } = await runMigrate({ DATABASE_URL: database.url });

		expect(output).toBe('info migrate: The database is migrated.\n');
		expect(code).toBe(0);
		expect(await databaseProblem(database.url)).toBeUndefined();
	});

	it('refuses, in one line without the password, where the database refuses its password', async () => {
		const wrong = new URL(inject('postgresUrl'));
		wrong.password = 'never-shown';

		const { output, code } = await runMigrate({ DATABASE_URL: wrong.href });

		expect(output).toBe(
			`error migrate: The database at ${wrong.host} can't be reached: password authentication failed for user "${wrong.username}".\n`
		);
		expect(code).toBe(1);
	});

	it("refuses, in one line, where the database can't be reached", async () => {
		const { output, code } = await runMigrate({
			DATABASE_URL: 'postgres://postgres:never-shown@127.0.0.1:1/postgres'
		});

		expect(output).toBe(
			"error migrate: The database at 127.0.0.1:1 can't be reached: connect ECONNREFUSED 127.0.0.1:1.\n"
		);
		expect(code).toBe(1);
	});

	it("refuses, in one line, where the database's address isn't set", async () => {
		const { output, code } = await runMigrate({});

		expect(output).toBe(
			"error migrate: DATABASE_URL is not set. Set it to the database's address, such as postgres://postgres:password@localhost:5432/postgres.\n"
		);
		expect(code).toBe(1);
	});
});

/**
 * Runs `migrate` from the sources, as the migrate service does, with the
 * variables given and none of those that the tool reads from the environment
 * that the tests run in, and gives what it wrote to standard output and
 * standard error, and its exit code.
 */
async function runMigrate(
	variables: Record<string, string>
): Promise<{ output: string; code: number | null }> {
	const others = Object.entries(process.env).filter(
		([name]) =>
			!name.startsWith('AI_VISIBILITY_') &&
			!['DATABASE_URL', 'ORIGIN', 'BETTER_AUTH_SECRET'].includes(name)
	);
	const migrate = spawn(process.execPath, [fileURLToPath(new URL('migrate.ts', import.meta.url))], {
		env: { ...Object.fromEntries(others), ...variables }
	});
	let output = '';
	migrate.stdout.on('data', (chunk) => (output += chunk));
	migrate.stderr.on('data', (chunk) => (output += chunk));
	const code = await new Promise<number | null>((resolve) => migrate.once('close', resolve));
	return { output, code };
}

/** The answers stored, as the database holds them, every column of each. */
async function everyAnswer(database: TestDatabase) {
	return database.db.$client.unsafe('select * from answer order by id');
}

/** The answers stored, each with its text and the country it was asked from, the oldest first. */
function storedAnswers(db: TestDatabase['db']) {
	return db
		.select({ text: tables.answer.text, country: tables.answer.country })
		.from(tables.answer)
		.orderBy(asc(tables.answer.askedAt));
}

/** The hits stored, each with its answer's text and its brand's name, in that order. */
function storedHits(db: TestDatabase['db']) {
	return db
		.select({
			answer: tables.answer.text,
			brand: tables.trackedBrand.name,
			kind: tables.hit.kind,
			nameVariant: tables.hit.nameVariant,
			address: tables.hit.address
		})
		.from(tables.hit)
		.innerJoin(tables.answer, eq(tables.answer.id, tables.hit.answerId))
		.innerJoin(tables.trackedBrand, eq(tables.trackedBrand.id, tables.hit.trackedBrandId))
		.orderBy(
			asc(tables.answer.askedAt),
			asc(tables.trackedBrand.name),
			asc(tables.hit.kind),
			asc(tables.hit.address)
		);
}

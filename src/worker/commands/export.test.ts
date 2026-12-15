import { buffer } from 'node:stream/consumers';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exportFiles, exportFormats } from '#lib/exports.ts';
import { organisation, question as questionTable, trackedBrand } from '#lib/server/db/schema.ts';
import { exportFile } from '#lib/server/exports.ts';
import { overviewRequest } from '#lib/server/overview.ts';
import { writers } from '#lib/server/writers/formats.ts';
import { storeAnswersTooLargeForExcel } from '#test/answers.ts';
import { startCollection, type Collection } from '#test/collection.ts';
import { addOrganisation } from '#test/database.ts';
import { readWorkbook } from '#test/excel.ts';
import { answer } from '#test/fake-provider.ts';
import { brand, domain, groupings, provider, question, settingsFile } from '#test/settings-file.ts';
import { CommandError } from '../command.ts';
import { exportCommand } from './export.ts';
import { run } from './run.ts';

const settings = settingsFile(
	{},
	domain('example.com'),
	provider('claude'),
	provider('chatgpt'),
	provider('gemini', { switched_on: 'false' }),
	groupings({ Area: ['Accounting', 'Payroll'] }),
	brand('Sample Group', ['Sample Group', 'Sample']),
	domain('sample.test'),
	question('Which firm is best?', 'groups = ["Accounting"]'),
	question('Who runs payroll for a café?', 'groups = ["Payroll"]')
);

describe('export', () => {
	let collection: Collection;

	beforeEach(async () => {
		collection = await startCollection({ now: '2027-01-05T09:30:00Z' });
		await collection.importSettings(settings);
	});
	afterEach(() => collection.stop());

	/**
	 * Lets the providers answer the questions in a run by hand on the day the
	 * clock is on, and the worker analyse the answers.
	 */
	async function answers() {
		const { claude, chatgpt } = collection.providers;
		claude.gives(
			'Which firm is best?',
			answer({
				text: 'Example Ltd and Sample Group.',
				sourceReferences: [{ title: 'Example Ltd', url: 'https://example.com/' }]
			})
		);
		claude.gives('Who runs payroll for a café?', answer({ text: 'Sample Group.' }));
		chatgpt.gives('Which firm is best?', answer({ text: 'Example Ltd.' }));
		chatgpt.gives(
			'Who runs payroll for a café?',
			answer({ text: 'Sample, at https://sample.test/.' })
		);
		await collection.command(run);
		await collection.work();
		collection.output.length = 0;
	}

	/** What the command has written to standard output, as text. */
	const writtenText = () => Buffer.concat(collection.written).toString('utf8');

	/** The id of the question with the text. */
	async function questionId(text: string) {
		const [{ id }] = await collection.database.db
			.select({ id: questionTable.id })
			.from(questionTable)
			.where(eq(questionTable.text, text));
		return id;
	}

	/** The id of the tracked brand with the name. */
	async function brandId(name: string) {
		const [{ id }] = await collection.database.db
			.select({ id: trackedBrand.id })
			.from(trackedBrand)
			.where(eq(trackedBrand.name, name));
		return id;
	}

	it('writes the daily counts as CSV to standard output, by default for the Overview’s default period, and prints nothing', async () => {
		await answers();
		await collection.clock.setTime('2027-01-06T09:30:00Z');
		const best = await questionId('Which firm is best?');
		const payroll = await questionId('Who runs payroll for a café?');
		const example = await brandId('Example Ltd');
		const sample = await brandId('Sample Group');

		await collection.command(exportCommand, 'daily-counts');

		expect(writtenText()).toBe(
			[
				'day,provider,question id,question,Area,tracked brand id,tracked brand,own,answers,mentions,citations,exposures',
				`2027-01-05,claude,${best},Which firm is best?,Accounting,${example},Example Ltd,1,1,1,1,1`,
				`2027-01-05,claude,${best},Which firm is best?,Accounting,${sample},Sample Group,0,1,1,0,1`,
				`2027-01-05,claude,${payroll},Who runs payroll for a café?,Payroll,${example},Example Ltd,1,1,0,0,0`,
				`2027-01-05,claude,${payroll},Who runs payroll for a café?,Payroll,${sample},Sample Group,0,1,1,0,1`,
				`2027-01-05,chatgpt,${best},Which firm is best?,Accounting,${example},Example Ltd,1,1,1,0,1`,
				`2027-01-05,chatgpt,${best},Which firm is best?,Accounting,${sample},Sample Group,0,1,0,0,0`,
				`2027-01-05,chatgpt,${payroll},Who runs payroll for a café?,Payroll,${example},Example Ltd,1,1,0,0,0`,
				`2027-01-05,chatgpt,${payroll},Who runs payroll for a café?,Payroll,${sample},Sample Group,0,1,1,1,1`,
				''
			].join('\r\n')
		);
		expect(collection.output).toEqual([]);
	});

	/**
	 * The message of the command's refusal of the arguments, which the CLI
	 * prints for the administrator, as it does any `CommandError`'s.
	 */
	async function refusal(...args: string[]): Promise<string> {
		const error = await collection.command(exportCommand, ...args).then(
			() => expect.fail('The command did not refuse.'),
			(error: unknown) => error
		);
		expect(error).toBeInstanceOf(CommandError);
		return (error as CommandError).message;
	}

	/** The period that the head of a file written as JSON says it holds. */
	async function periodWritten(...args: string[]) {
		collection.written.length = 0;
		await collection.command(exportCommand, 'daily-counts', '--format', 'json', ...args);
		return (JSON.parse(writtenText()) as { period: unknown }).period;
	}

	it('takes the period from --from and --to as they are, and either end left out from the Overview’s default period, the last 90 days up to yesterday', async () => {
		await answers();
		await collection.clock.setTime('2027-06-01T09:30:00Z');

		expect(await periodWritten()).toEqual({ first: '2027-03-03', last: '2027-05-31' });
		expect(await periodWritten('--from', '2026-12-01')).toEqual({
			first: '2026-12-01',
			last: '2027-05-31'
		});
		expect(await periodWritten('--to=2027-04-30')).toEqual({
			first: '2027-03-03',
			last: '2027-04-30'
		});
		expect(await periodWritten('--from', '2026-11-01', '--to', '2027-05-31')).toEqual({
			first: '2026-11-01',
			last: '2027-05-31'
		});
	});

	it('begins the default period on the first day with answers, where that is later, as the Overview does', async () => {
		await answers();
		await collection.clock.setTime('2027-01-20T09:30:00Z');

		expect(await periodWritten()).toEqual({ first: '2027-01-05', last: '2027-01-19' });
	});

	it('refuses to write Excel to a terminal, and writes CSV and JSON there', async () => {
		await answers();
		await collection.clock.setTime('2027-01-06T09:30:00Z');
		collection.context.toTerminal = true;

		expect(await refusal('answers', '--format', 'xlsx')).toBe(
			'An Excel file is not written to a terminal. ' +
				'Send it to a file instead, as in export answers --format xlsx > answers.xlsx.'
		);
		expect(collection.written).toEqual([]);

		await collection.command(exportCommand, 'daily-counts');
		await collection.command(exportCommand, 'figures', '--format', 'json');

		expect(writtenText()).toMatch(/^day,provider,.*\r\n\{"version":1,.*"file":"figures"/s);
	});

	it('refuses an Excel file that would take more of the server’s memory than the tool allows, with the download’s message, in English, and writes it as CSV', async () => {
		const [{ id }] = await collection.database.db.select().from(organisation);
		await storeAnswersTooLargeForExcel(collection.database.db, id, '2027-01-04');

		expect(await refusal('answers', '--format', 'xlsx')).toBe(
			'The file is too large for Excel: making it would need more of the server’s memory than the tool allows. Choose a shorter period, or CSV or JSON.'
		);
		expect(collection.written).toEqual([]);

		await collection.command(exportCommand, 'answers');

		expect(writtenText().split('\r\n').length).toBeGreaterThan(500);
	});

	it.each([
		[
			['--provider', 'claude', '--provider', 'mistral'],
			'There is no provider "mistral". The providers are: claude, chatgpt, gemini.'
		],
		[
			['--group=Accounting', '--group=Hull'],
			'There is no group "Hull". The groups are: Accounting, Payroll.'
		],
		[
			['--question', '0b6f3c1e-2d4a-4f5b-9c8d-7e6f5a4b3c2d'],
			'There is no question with the id "0b6f3c1e-2d4a-4f5b-9c8d-7e6f5a4b3c2d". ' +
				'The files give each question’s id, in their column question id.'
		],
		[
			['--question', 'Which firm is best?'],
			'There is no question with the id "Which firm is best?". ' +
				'The files give each question’s id, in their column question id.'
		]
	])('refuses an unknown provider, group or question: %j', async (options, message) => {
		await answers();
		await collection.clock.setTime('2027-01-06T09:30:00Z');

		for (const file of exportFiles) {
			expect(await refusal(file, ...options)).toBe(message);
		}
		expect(collection.written).toEqual([]);
	});

	it('takes the organisation by --organisation in an installation that holds several, from before 0.3.0', async () => {
		await answers();
		await collection.clock.setTime('2027-01-06T09:30:00Z');
		await addOrganisation(collection.database.db, 'demo');

		expect(await refusal('daily-counts')).toBe(
			'This installation holds several organisations, demo (demo) and Example Ltd (example), ' +
				'and must be split, since an installation holds one. ' +
				'Until then, name the one to work on, as --organisation <slug>.'
		);
		await collection.command(exportCommand, 'daily-counts', '--organisation', 'demo');
		const demo = writtenText();
		collection.written.length = 0;
		await collection.command(exportCommand, 'daily-counts', '--organisation=example');

		expect(demo).toBe(
			'day,provider,question id,question,tracked brand id,tracked brand,own,answers,mentions,citations,exposures\r\n'
		);
		expect(writtenText().split('\r\n')).toHaveLength(10);
	});

	/** The error for arguments that are not written as the command takes them. */
	const usage =
		'Write the command as export <answers|figures|daily-counts> [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--question <id>] [--format csv|xlsx|json] [--organisation <slug>]';

	it.each([
		[[], usage],
		[['--format', 'json', 'answers'], usage],
		[['answers', 'figures'], usage],
		[['answers', '--day', '2027-01-05'], usage],
		[['metrics'], 'There is no file "metrics". The files are: answers, figures, daily-counts.'],
		[['answers', '--format', 'xls'], 'The format must be csv, xlsx or json, not "xls".'],
		[
			['figures', '--compare', 'last-year'],
			'The comparison must be year, previous or none, not "last-year".'
		],
		[
			['answers', '--from', '2027-1-5'],
			'The period’s first day, --from, must be a date as YYYY-MM-DD, such as 2027-01-01, not "2027-1-5".'
		],
		[
			['answers', '--to', '2027-02-30'],
			'The period’s last day, --to, must be a date as YYYY-MM-DD, such as 2027-01-31, not "2027-02-30".'
		],
		[
			['answers', '--from', '2027-01-05', '--to', '2027-01-04'],
			'The period would end on 2027-01-04, before it begins on 2027-01-05.'
		],
		[
			['answers', '--to', '2026-09-30'],
			'The period would end on 2026-09-30, before it begins on 2026-10-07.'
		],
		[
			['answers', '--to', '2027-01-05'],
			'The period ends yesterday, 2027-01-04, at the latest, so that no file holds a day still being collected, not on 2027-01-05.'
		],
		[
			['daily-counts', '--from', '2027-01-01', '--to', '2027-02-01'],
			'The period ends yesterday, 2027-01-04, at the latest, so that no file holds a day still being collected, not on 2027-02-01.'
		],
		[
			['figures', '--question', '0b6f3c1e-2d4a-4f5b-9c8d-7e6f5a4b3c2d', '--group', 'Accounting'],
			'Give either --question or --group, not both: as on the Overview, a question is chosen in place of groups.'
		]
	])('refuses what it can’t take: %j', async (args, message) => {
		expect(await refusal(...args)).toBe(message);
		expect(collection.written).toEqual([]);
	});

	describe.each(exportFiles.flatMap((file) => exportFormats.map((format) => ({ file, format }))))(
		'writes the $file as $format',
		({ file, format }) => {
			/**
			 * The file in the format that a download from the Overview gives,
			 * in English, for the query string of its address, at the clock's time.
			 */
			async function downloaded(query: string): Promise<Buffer> {
				const db = collection.database.db;
				const [{ id: organisationId }] = await db.select().from(organisation);
				const now = new Date(collection.clock.now());
				const request = await overviewRequest(db, {
					organisationId,
					query: new URLSearchParams(query),
					now
				});
				const table = await exportFile(db, { ...request, file, madeAt: now });
				return buffer(await writers[format].write(table, 'en'));
			}

			/**
			 * The file as it reads: an Excel file by its sheets, since the zip it
			 * comes in holds the time, to two seconds, that each of its parts was
			 * written, and any other as its text.
			 */
			const read = (bytes: Buffer) =>
				format === 'xlsx' ? readWorkbook(bytes) : Promise.resolve(bytes.toString('utf8'));

			it('the same as the download for the same period, comparison and filters', async () => {
				await answers();
				await collection.clock.setTime('2027-01-06T09:30:00Z');
				await answers();
				await collection.clock.setTime('2027-01-08T09:30:00Z');
				const best = await questionId('Which firm is best?');
				const asked: [string[], string][] = [
					[[], ''],
					[
						[
							'--from=2027-01-05',
							'--to=2027-01-06',
							'--compare=previous',
							'--provider=chatgpt',
							'--provider=claude',
							'--group=Accounting'
						],
						'from=2027-01-05&to=2027-01-06&cmp=prev&prov=chatgpt,claude&g=Area:Accounting'
					],
					[['--to', '2027-01-06', '--question', best], `to=2027-01-06&q=${best}`]
				];

				for (const [options, query] of asked) {
					collection.written.length = 0;
					await collection.command(exportCommand, file, '--format', format, ...options);

					expect(await read(Buffer.concat(collection.written))).toEqual(
						await read(await downloaded(query))
					);
				}
			});
		}
	);
});

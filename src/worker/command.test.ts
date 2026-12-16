import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection } from '#test/collection.ts';
import { addOrganisation } from '#test/database.ts';
import { settingsFile } from '#test/settings-file.ts';
import packageJson from '../../package.json' with { type: 'json' };
import { CommandError, type Command } from './command.ts';
import { check } from './commands/check.ts';
import { metrics } from './commands/metrics.ts';
import { run } from './commands/run.ts';
import { status } from './commands/status.ts';

/**
 * The commands that work on the installation's organisation, each with the
 * first lines it prints for an organisation, the last of which names it, and
 * how it is written. `status` names the release first.
 */
const commands: [string, Command, (organisation: string) => string[], string][] = [
	[
		'run',
		run,
		(o) => [
			`Started a run by hand for ${o}: 0 calls, 0 active questions to 0 providers switched on.`
		],
		'run [--organisation <slug>]'
	],
	[
		'status',
		status,
		(o) => [`Konzilo AI Visibility ${packageJson.version}`, `Organisation: ${o}`],
		'status [--organisation <slug>]'
	],
	[
		'check',
		check,
		(o) => [`No provider is switched on for ${o}.`],
		'check [--save <folder>] [--organisation <slug>]'
	],
	[
		'metrics',
		metrics,
		(o) => [`Organisation: ${o}`],
		'metrics [--day YYYY-MM-DD] [--window <days>] [--compare year|previous|none] [--provider <name>]… [--group <name>]… [--organisation <slug>]'
	]
];

describe.each(commands)('%s', (_, command, firstLines, usage) => {
	let collection: Collection;

	beforeEach(async () => (collection = await startCollection({ now: '2027-01-05T09:30:00Z' })));
	afterEach(() => collection.stop());

	/** Expects the command to have printed these lines first. */
	const expectFirst = (lines: string[]) =>
		expect(collection.output.slice(0, lines.length)).toEqual(lines);

	it('works on the installation’s organisation without naming it', async () => {
		await collection.importSettings(settingsFile());

		await collection.command(command);

		expectFirst(firstLines('Example Ltd (example)'));
	});

	it('works on the organisation that --organisation names, also where it is the only one', async () => {
		await collection.importSettings(settingsFile());

		await collection.command(command, '--organisation', 'example');

		expectFirst(firstLines('Example Ltd (example)'));
	});

	it('refuses an organisation that the installation does not hold, and names the one it does', async () => {
		await collection.importSettings(settingsFile());

		await expect(collection.command(command, '--organisation', 'demo')).rejects.toThrow(
			new CommandError(
				'There is no organisation with the slug "demo". This installation holds Example Ltd (example).'
			)
		);
	});

	it('refuses the slug as an argument of its own, as before 0.3.0, saying how to write the command', async () => {
		await collection.importSettings(settingsFile());

		await expect(collection.command(command, 'example')).rejects.toThrow(
			new CommandError(`Write the command as ${usage}`)
		);
		expect(collection.output).toEqual([]);
	});

	it('says when the installation holds no organisation yet, and how to import one or set the installation up', async () => {
		await expect(collection.command(command)).rejects.toThrow(
			new CommandError(
				'This installation holds no organisation yet. ' +
					'Import its settings file first, with import <file>, ' +
					'or set the installation up with link, which can create the organisation too.'
			)
		);
	});

	describe('in an installation that holds several organisations, from before 0.3.0', () => {
		beforeEach(async () => {
			await collection.importSettings(settingsFile());
			await addOrganisation(collection.database.db, 'demo');
			await collection.importSettings(settingsFile({ slug: 'demo', name: 'Demo Ltd' }));
		});

		it('refuses to work without --organisation, and lists the organisations', async () => {
			await expect(collection.command(command)).rejects.toThrow(
				new CommandError(
					'This installation holds several organisations, Demo Ltd (demo) and Example Ltd (example), ' +
						'and must be split, since an installation holds one. ' +
						'Until then, name the one to work on, as --organisation <slug>.'
				)
			);
			// status names the release first even so, for bin/upgrade.
			expect(collection.output).toEqual(
				command === status ? [`Konzilo AI Visibility ${packageJson.version}`] : []
			);
		});

		it('works on the one that --organisation names', async () => {
			await collection.command(command, '--organisation', 'demo');

			expectFirst(firstLines('Demo Ltd (demo)'));
		});
	});
});

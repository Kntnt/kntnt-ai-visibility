// The tests of bin/upgrade, in an installation of the test's own, with a
// fake Docker (see test/upgrade.ts). The smoke test upgrades a real stack.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { envFile, makeInstallation, type Installation } from '#test/upgrade.ts';

/** A backup's name, as bin/upgrade gives it, for the version upgraded to. */
const backupBefore = (version: string): string =>
	expect.stringMatching(
		new RegExp(`^before-${version.replaceAll('.', '\\.')}-\\d{4}-\\d\\d-\\d\\d-\\d{4}\\.dump$`)
	) as string;

describe('bin/upgrade', () => {
	let installation: Installation;

	beforeEach(async () => (installation = await makeInstallation()));
	afterEach(() => installation.remove());

	/** That 0.8.0 still runs, with the checkout, .env and the database as they were, and no backup. */
	async function expectNothingChanged() {
		const docker = await installation.docker();
		expect(docker.running).toBe('0.8.0');
		expect(docker.database).toBe('the answers');
		expect(docker.calls.filter((call) => /^compose (up|stop)/.test(call))).toEqual([]);
		expect(await installation.checkout()).toBe('v0.8.0');
		expect(await installation.env()).toBe(envFile('0.8.0'));
		expect(await installation.backups()).toEqual([]);
	}

	describe('refuses to start, changing nothing, with one line that says what to do, and exit code 3', () => {
		beforeEach(() => installation.release('0.9.0'));

		it('where the version is not three numbers', async () => {
			for (const version of ['0.9', 'v0.9.0', '0.9.0-beta']) {
				expect(await installation.upgrade('--roll-back', version)).toEqual({
					output: `${version} is no version of three numbers. Give the version of the release to upgrade to, such as 0.9.0.\n`,
					code: 3
				});
			}
			await expectNothingChanged();
		});

		it('where the version is not higher than the one that runs, since going back is a restore', async () => {
			for (const version of ['0.8.0', '0.7.10']) {
				expect(await installation.upgrade('--roll-back', version)).toEqual({
					output:
						`${version} is not higher than 0.8.0, the version that runs, as AI_VISIBILITY_VERSION in .env says. ` +
						'Going back to an earlier release is a restore of the backup made before the upgrade, as Upgrading in the guide to running the tool says.\n',
					code: 3
				});
			}
			await expectNothingChanged();
		});

		it('where .env and the checkout name different releases, as after an upgrade by hand left halfway', async () => {
			await installation.git('fetch', '--quiet', '--tags');
			await installation.git('checkout', '--quiet', 'v0.9.0');

			expect(await installation.upgrade('--roll-back', '0.9.0')).toEqual({
				output:
					'.env names 0.8.0, in AI_VISIBILITY_VERSION, but the checkout is at v0.9.0, as after an upgrade by hand left halfway. ' +
					'Make them name the release that runs, as Upgrading in the guide to running the tool says, and run bin/upgrade again.\n',
				code: 3
			});
			await installation.git('checkout', '--quiet', 'v0.8.0');
			await expectNothingChanged();
		});

		it('where standard input is no terminal, and neither --roll-back nor --no-roll-back says whether to go back', async () => {
			expect(await installation.upgrade('0.9.0')).toEqual({
				output:
					'Standard input is no terminal, so nobody can be asked whether to go back where the switch fails. ' +
					'Say it with --roll-back or --no-roll-back.\n',
				code: 3
			});
			await expectNothingChanged();
		});
	});

	describe('checks, and changes nothing where a check fails, with one line for each problem, all at once, and exit code 3', () => {
		const image = 'ghcr.io/konzilo/konzilo-ai-visibility:0.9.0';
		const found = 'Nothing is changed, since the upgrade to 0.9.0 found these problems:';
		const dirty =
			"- The checkout has changes of its own to tracked files, which git status lists. Keep them elsewhere and undo them, as with git stash, since the upgrade checks out the new release's files.";

		it('that the checkout has no changes of its own, and that the release’s image is there or can be pulled', async () => {
			await installation.release('0.9.0', { image: 'missing' });
			await writeFile(join(installation.folder, 'compose.yaml'), 'changed\n');

			expect(await installation.upgrade('--roll-back', '0.9.0')).toEqual({
				output: [
					`Pulling the image ${image}.`,
					found,
					dirty,
					`- The image ${image} is not here, and can't be pulled: Error response from daemon: manifest for ${image} not found: manifest unknown. ` +
						"A release's image is published some minutes after its tag, so where the release is new, try again in a while.",
					''
				].join('\n'),
				code: 3
			});
			await installation.git('checkout', '--', 'compose.yaml');
			await expectNothingChanged();
		});

		it('that the tag of the release is there, after fetching the tags', async () => {
			await writeFile(join(installation.folder, 'compose.yaml'), 'changed\n');

			expect(await installation.upgrade('--roll-back', '0.9.0')).toEqual({
				output: [
					`Pulling the image ${image}.`,
					found,
					dirty,
					'- There is no tag v0.9.0, even after fetching the tags. The releases are at https://github.com/konzilo/konzilo-ai-visibility/releases.',
					`- The image ${image} is not here, and can't be pulled: Error response from daemon: manifest for ${image} not found: manifest unknown. ` +
						"A release's image is published some minutes after its tag, so where the release is new, try again in a while.",
					''
				].join('\n'),
				code: 3
			});
			await installation.git('checkout', '--', 'compose.yaml');
			await expectNothingChanged();
		});

		it('that .env passes the new release’s check of the environment, for the app and for the worker, each mistake once', async () => {
			await installation.release('0.9.0');
			const keySecret =
				'AI_VISIBILITY_KEY_SECRET has 9 characters; it needs at least 32. Make one with openssl rand -base64 32.';
			await installation.setDocker({
				mistakes: {
					'0.9.0': {
						app: [
							'BETTER_AUTH_SECRET is not set. Make one with openssl rand -base64 32.',
							keySecret
						],
						worker: [keySecret]
					}
				}
			});

			expect(await installation.upgrade('--roll-back', '0.9.0')).toEqual({
				output: [
					found,
					'- BETTER_AUTH_SECRET is not set. Make one with openssl rand -base64 32.',
					`- ${keySecret}`,
					''
				].join('\n'),
				code: 3
			});
			const { calls } = await installation.docker();
			for (const service of ['app', 'worker']) {
				expect(calls).toContain(
					`compose --file <compose.yaml of 0.9.0> --project-directory ${installation.folder} ` +
						`run --rm --no-deps -T --quiet-pull ${service} node src/worker/check-environment.ts ${service}`
				);
			}
			await expectNothingChanged();
		});

		it('counting Compose’s own refusal of what .env lacks as a failed check', async () => {
			await installation.release('0.9.0');
			const refusal =
				'error while interpolating services.migrate.environment.DATABASE_URL: required variable POSTGRES_PASSWORD is missing a value: Set POSTGRES_PASSWORD in .env';
			await installation.setDocker({ refusal });

			expect(await installation.upgrade('--roll-back', '0.9.0')).toEqual({
				output: [found, `- ${refusal}`, ''].join('\n'),
				code: 3
			});
			await expectNothingChanged();
		});
	});

	it('pulls the release’s image where it is not here', async () => {
		await installation.release('0.9.0', { image: 'pullable' });

		const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

		expect(output).toContain('Pulling the image ghcr.io/konzilo/konzilo-ai-visibility:0.9.0.');
		expect(code).toBe(0);
		expect((await installation.docker()).running).toBe('0.9.0');
	});

	it('checks .env with the installation’s own compose.override.yaml, as the switch starts the release with it', async () => {
		await installation.release('0.9.0');
		await writeFile(
			join(installation.folder, 'compose.override.yaml'),
			'services:\n  app:\n    environment:\n      AI_VISIBILITY_ADDRESS: other.example.com\n' +
				'# The compose.override.yaml of the installation\n'
		);

		expect((await installation.upgrade('--roll-back', '0.9.0')).code).toBe(0);

		const { calls } = await installation.docker();
		const files =
			'--file <compose.yaml of 0.9.0> --file <compose.override.yaml of the installation>';
		expect(calls).toContain(
			`compose ${files} --project-directory ${installation.folder} config --quiet`
		);
		for (const service of ['app', 'worker']) {
			expect(calls).toContain(
				`compose ${files} --project-directory ${installation.folder} ` +
					`run --rm --no-deps -T --quiet-pull ${service} node src/worker/check-environment.ts ${service}`
			);
		}
	});

	it('lists the variables of the new .env.example that .env lacks, and goes on', async () => {
		await installation.release('0.9.0', {
			envExample: [
				'# Something new, which must be set.',
				'AI_VISIBILITY_SOMETHING_NEW=""',
				'# Something new, which may be set.',
				'# AI_VISIBILITY_SOMETHING_OPTIONAL="1"'
			]
		});

		const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

		expect(output).toContain(
			"The new release's .env.example has variables that .env lacks, which it explains: AI_VISIBILITY_SOMETHING_NEW, AI_VISIBILITY_SOMETHING_OPTIONAL.\n"
		);
		expect(code).toBe(0);
	});

	describe('where releases after the one that runs ask for steps of your own', () => {
		beforeEach(async () => {
			await installation.release('0.9.0', { asksForSteps: true });
			await installation.release('0.10.0');
			await installation.release('0.11.0', { asksForSteps: true });
		});

		const listed = [
			'These releases ask for steps of your own, which their Upgrading sections in the changelog give: 0.9.0, 0.11.0.',
			'https://github.com/konzilo/konzilo-ai-visibility/blob/v0.11.0/CHANGELOG.md'
		];

		it('lists them, and stops, changing nothing, with exit code 3, where no terminal can be asked and --steps-taken is not given', async () => {
			expect(await installation.upgrade('--roll-back', '0.11.0')).toEqual({
				output: [
					...listed,
					'Nothing is changed, since standard input is no terminal to ask whether you have taken them. Take them, and run bin/upgrade again with --steps-taken.',
					''
				].join('\n'),
				code: 3
			});
			await expectNothingChanged();
		});

		it('lists them, and goes on where --steps-taken says that they are taken', async () => {
			const { output, code } = await installation.upgrade('--roll-back', '--steps-taken', '0.11.0');

			expect(output).toContain(
				[...listed, '--steps-taken says that you have taken them.', ''].join('\n')
			);
			expect(code).toBe(0);
			expect((await installation.docker()).running).toBe('0.11.0');
		});

		it('lists only those up to the release upgraded to', async () => {
			const { output, code } = await installation.upgrade('--roll-back', '--steps-taken', '0.10.0');

			expect(output).toContain(
				'These releases ask for steps of your own, which their Upgrading sections in the changelog give: 0.9.0.\n' +
					'https://github.com/konzilo/konzilo-ai-visibility/blob/v0.10.0/CHANGELOG.md\n'
			);
			expect(code).toBe(0);
		});

		it('lists none up to the release that runs', async () => {
			await installation.upgrade('--roll-back', '--steps-taken', '0.9.0');

			const { output, code } = await installation.upgrade('--roll-back', '0.10.0');

			expect(output).not.toContain('steps');
			expect(code).toBe(0);
			expect((await installation.docker()).running).toBe('0.10.0');
		});
	});

	it('asks nothing where no release after the one that runs asks for steps', async () => {
		await installation.release('0.9.0');

		const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

		expect(output).not.toContain('steps');
		expect(code).toBe(0);
	});

	it('keeps only the latest backup it made after an upgrade that succeeded', async () => {
		await installation.release('0.9.0');
		await installation.release('0.10.0');
		await installation.upgrade('--roll-back', '0.9.0');
		await writeFile(
			join(installation.folder, 'backups/notes.txt'),
			'Kept by whoever runs the server.'
		);
		await installation.setDocker({ database: 'the answers of 0.9.0' });

		expect((await installation.upgrade('--roll-back', '0.10.0')).code).toBe(0);

		expect(await installation.backups()).toEqual([
			{ name: backupBefore('0.10.0'), holds: 'PGDMP the answers of 0.9.0', mode: 0o600 },
			{
				name: 'notes.txt',
				holds: 'Kept by whoever runs the server.',
				mode: expect.any(Number) as number
			}
		]);
	});

	it('stops, changing nothing, with exit code 3, where the backup fails, and leaves no backup', async () => {
		await installation.release('0.9.0');
		await installation.setDocker({ dumpFails: true });

		const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

		expect(output).toContain('pg_dump: error: connection to server failed\n');
		expect(output).toContain('The backup failed, so nothing is changed.\n');
		expect(code).toBe(3);
		await expectNothingChanged();
	});

	describe('where the switch fails', () => {
		const failed = (backup: string) => [
			`Stopped halfway, keeping every backup. To go back to 0.8.0 by hand, in ${installation.folder}:`,
			'  git checkout v0.8.0',
			'  # Set AI_VISIBILITY_VERSION to 0.8.0 in .env, then:',
			`  bin/restore < ${backup}`,
			''
		];

		beforeEach(async () => {
			await installation.release('0.9.0');
			await mkdir(join(installation.folder, 'backups'));
			await writeFile(
				join(installation.folder, 'backups/before-0.8.0-2027-01-01-1030.dump'),
				'PGDMP 0.7.0’s answers'
			);
			await installation.setDocker({
				failing: ['0.9.0'],
				logged: {
					'0.8.0': { app: ['warn app: A line of the release that ran.'] },
					'0.9.0': {
						migrate: [
							'info migrate: Not to be shown.',
							'error migrate: A migration failed: relation "worker_heartbeat" already exists'
						]
					}
				}
			});
		});

		it('prints the warn and error lines that the new release logged, and goes back with --roll-back, with the data as before, keeping the latest backup alone, with exit code 4', async () => {
			const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

			expect(output).toContain(
				[
					'The switch to 0.9.0 failed: Compose could not start it.',
					'What 0.9.0’s migrate, app and worker logged as warn or error:',
					'  error migrate: A migration failed: relation "worker_heartbeat" already exists',
					'Going back to 0.8.0, with the backup made before the upgrade, as --roll-back says.',
					''
				].join('\n')
			);
			expect(output).not.toContain('Not to be shown');
			expect(output).not.toContain('A line of the release that ran');
			const [{ name: backup }] = await installation.backups();
			expect(output).toContain(
				`Went back to 0.8.0, which runs with the data as before the upgrade, from backups/${backup}.\n`
			);
			expect(code).toBe(4);
			const docker = await installation.docker();
			expect(docker.running).toBe('0.8.0');
			expect(docker.database).toBe('the answers');
			expect(await installation.checkout()).toBe('v0.8.0');
			expect(await installation.env()).toBe(envFile('0.8.0'));
			expect(await installation.backups()).toEqual([
				{ name: backupBefore('0.9.0'), holds: 'PGDMP the answers', mode: 0o600 }
			]);
		});

		it('stops halfway with --no-roll-back, keeping every backup and printing the steps to go back by hand, with exit code 5', async () => {
			const { output, code } = await installation.upgrade('--no-roll-back', '0.9.0');

			const backups = await installation.backups();
			expect(backups).toEqual([
				{
					name: 'before-0.8.0-2027-01-01-1030.dump',
					holds: 'PGDMP 0.7.0’s answers',
					mode: expect.any(Number) as number
				},
				{ name: backupBefore('0.9.0'), holds: 'PGDMP the answers', mode: 0o600 }
			]);
			expect(output).toContain(
				'  error migrate: A migration failed: relation "worker_heartbeat" already exists\n'
			);
			expect(output).toContain(failed(`backups/${backups[1].name}`).join('\n'));
			expect(code).toBe(5);
			expect(await installation.checkout()).toBe('v0.9.0');
			expect(await installation.env()).toBe(envFile('0.9.0'));
		});

		it('stops halfway, keeping every backup, where going back fails, with exit code 5', async () => {
			await installation.setDocker({ failing: ['0.9.0', '0.8.0'] });

			const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

			const backups = await installation.backups();
			expect(backups).toHaveLength(2);
			expect(output).toContain('Going back to 0.8.0 failed.\n');
			expect(output).toContain(failed(`backups/${backups[1].name}`).join('\n'));
			expect(code).toBe(5);
		});

		it('goes back to a release that names itself otherwise, by the version that status names, with exit code 4', async () => {
			await installation.setDocker({ names: { '0.8.0': 'An Earlier Name 0.8.0' } });

			const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

			expect(output).toContain(
				'Went back to 0.8.0, which runs with the data as before the upgrade, from backups/'
			);
			expect(code).toBe(4);
			const docker = await installation.docker();
			expect(docker.running).toBe('0.8.0');
			expect(docker.database).toBe('the answers');
		});

		it('where status names another release than the new one', async () => {
			await installation.setDocker({
				failing: [],
				names: { '0.9.0': 'Konzilo AI Visibility 0.8.5' },
				logged: { '0.9.0': { worker: ['warn planner: The day’s run is late.'] } }
			});

			const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

			expect(output).toContain(
				'The switch to 0.9.0 failed: status names Konzilo AI Visibility 0.8.5, not 0.9.0.\n' +
					'What 0.9.0’s migrate, app and worker logged as warn or error:\n' +
					'  warn planner: The day’s run is late.\n'
			);
			expect(code).toBe(4);
			expect((await installation.docker()).running).toBe('0.8.0');
		});
	});

	describe('where it fails unexpectedly, as when it is stopped', () => {
		beforeEach(() => installation.release('0.9.0'));

		it('exits with 3 while it fetches the tags, before the new release’s bin/upgrade runs, with nothing changed', async () => {
			const { output, code } = await installation.upgradeKilledAt(
				'git fetch',
				'--roll-back',
				'0.9.0'
			);

			expect(output).toContain(
				'An unexpected failure stopped the upgrade, with nothing changed.\n'
			);
			expect(code).toBe(3);
			await expectNothingChanged();
		});

		it('exits with 3 while it backs the database up, leaving no backup', async () => {
			const { output, code } = await installation.upgradeKilledAt('exec', '--roll-back', '0.9.0');

			expect(output).toContain(
				'An unexpected failure stopped the upgrade, with nothing changed.\n'
			);
			expect(code).toBe(3);
			await expectNothingChanged();
		});

		it('exits with 3 before the switch begins, with nothing changed', async () => {
			const { output, code } = await installation.upgradeKilledAt(
				'image inspect',
				'--roll-back',
				'0.9.0'
			);

			expect(output).toContain(
				'An unexpected failure stopped the upgrade, with nothing changed.\n'
			);
			expect(code).toBe(3);
			await expectNothingChanged();
		});

		it('exits with 5 after the switch begins, keeping the backup and printing the steps to go back by hand', async () => {
			const { output, code } = await installation.upgradeKilledAt('up', '--roll-back', '0.9.0');

			const [{ name: backup }] = await installation.backups();
			expect(output).toContain(
				'An unexpected failure stopped the upgrade halfway.\n' +
					`Stopped halfway, keeping every backup. To go back to 0.8.0 by hand, in ${installation.folder}:\n` +
					'  git checkout v0.8.0\n' +
					'  # Set AI_VISIBILITY_VERSION to 0.8.0 in .env, then:\n' +
					`  bin/restore < backups/${backup}\n`
			);
			expect(code).toBe(5);
		});

		it('exits with 3 where the new release’s bin/upgrade is killed before the switch begins, so that it can say nothing, with nothing changed', async () => {
			const { output, code } = await installation.upgradeCutShortAt(
				'image inspect',
				'--roll-back',
				'0.9.0'
			);

			expect(output).toContain(
				'An unexpected failure stopped the upgrade, with nothing changed.\n'
			);
			expect(code).toBe(3);
			await expectNothingChanged();
		});

		it('exits with 5 where the new release’s bin/upgrade is killed after the switch begins, printing the steps to go back by hand', async () => {
			const { output, code } = await installation.upgradeCutShortAt('up', '--roll-back', '0.9.0');

			const [{ name: backup }] = await installation.backups();
			expect(output).toContain(
				'An unexpected failure stopped the upgrade halfway.\n' +
					`Stopped halfway, keeping every backup. To go back to 0.8.0 by hand, in ${installation.folder}:\n` +
					'  git checkout v0.8.0\n' +
					'  # Set AI_VISIBILITY_VERSION to 0.8.0 in .env, then:\n' +
					`  bin/restore < backups/${backup}\n`
			);
			expect(code).toBe(5);
		});
	});

	it('refuses wrong use, changing nothing, with exit code 2', async () => {
		await installation.release('0.9.0');
		const usage = 'Run it as bin/upgrade [--roll-back | --no-roll-back] [--steps-taken] <version>';

		expect(await installation.upgrade('--roll-back', '--force', '0.9.0')).toEqual({
			output: `There is no option --force. ${usage}\n`,
			code: 2
		});
		expect(await installation.upgrade('--roll-back')).toEqual({
			output: `Give the version to upgrade to, such as 0.9.0. ${usage}\n`,
			code: 2
		});
		expect(await installation.upgrade('--roll-back', '0.9.0', '0.10.0')).toEqual({
			output: `Give one version. ${usage}\n`,
			code: 2
		});
		expect(await installation.upgrade('--roll-back', '--no-roll-back', '0.9.0')).toEqual({
			output: `Give --roll-back or --no-roll-back, not both. ${usage}\n`,
			code: 2
		});
		await expectNothingChanged();
	});

	it('backs up, checks the new release out, sets its version in .env and starts it, keeping the backup, readable by its owner alone', async () => {
		await installation.release('0.9.0');

		const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

		expect(code).toBe(0);
		expect(output).toContain('Konzilo AI Visibility 0.9.0 runs.');
		const docker = await installation.docker();
		expect(docker.running).toBe('0.9.0');
		expect(docker.database).toBe('the answers');
		expect(await installation.checkout()).toBe('v0.9.0');
		expect(await installation.env()).toBe(envFile('0.9.0'));
		expect(await installation.backups()).toEqual([
			{ name: backupBefore('0.9.0'), holds: 'PGDMP the answers', mode: 0o600 }
		]);
	});

	it('takes a new release that names itself otherwise as running, by the version that status names, with exit code 0', async () => {
		await installation.release('0.9.0');
		await installation.setDocker({ names: { '0.9.0': 'A Later Name 0.9.0' } });

		const { output, code } = await installation.upgrade('--roll-back', '0.9.0');

		expect(output).toContain('A Later Name 0.9.0 runs.');
		expect(code).toBe(0);
		expect((await installation.docker()).running).toBe('0.9.0');
		expect(await installation.checkout()).toBe('v0.9.0');
	});

	it('runs the new release’s own bin/upgrade, from outside the checkout, with the options given, and exits as it does', async () => {
		await installation.release('0.9.0', {
			upgrade: [
				'#!/usr/bin/env bash',
				'echo "0.9.0’s bin/upgrade runs from $0, for $AI_VISIBILITY_UPGRADE_FOLDER, with $*"',
				'exit 4',
				''
			].join('\n')
		});

		const { output, code } = await installation.upgrade('--no-roll-back', '0.9.0');

		expect(code).toBe(4);
		const [, script, folder, args] =
			/^0\.9\.0’s bin\/upgrade runs from (.+), for (.+), with (.*)\n$/.exec(output) ?? [];
		expect(script.startsWith(installation.folder)).toBe(false);
		expect(folder).toBe(installation.folder);
		expect(args).toBe('--no-roll-back 0.9.0');
	});
});

// The tests of bin/upgrade, in an installation of the test's own, with a
// fake Docker (see test/upgrade.ts). The smoke test upgrades a real stack.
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
		expect(output).toContain('Kntnt AI Visibility 0.9.0 runs.');
		const docker = await installation.docker();
		expect(docker.running).toBe('0.9.0');
		expect(docker.database).toBe('the answers');
		expect(await installation.checkout()).toBe('v0.9.0');
		expect(await installation.env()).toBe(envFile('0.9.0'));
		expect(await installation.backups()).toEqual([
			{ name: backupBefore('0.9.0'), holds: 'PGDMP the answers', mode: 0o600 }
		]);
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

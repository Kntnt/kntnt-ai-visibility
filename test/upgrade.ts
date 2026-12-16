// An installation for the tests of bin/upgrade: a clone, checked out at a
// release's tag, of a repository of the test's own, with releases that the
// test tags in it, and a fake Docker on the PATH (see fake-docker.ts) that
// keeps the images, the release that runs and the database. Neither GitHub
// nor Docker is asked.
import { execFile, spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import {
	chmod,
	cp,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	rm,
	stat,
	writeFile
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { FakeDockerState } from './fake-docker.ts';

const run = promisify(execFile);
const root = fileURLToPath(new URL('..', import.meta.url));
const image = 'ghcr.io/konzilo/konzilo-ai-visibility';

/**
 * Git as the tests run it, and bin/upgrade in them: with no configuration of
 * the developer's, such as a signature or a hook, and with an author.
 */
const gitEnvironment = {
	GIT_CONFIG_GLOBAL: '/dev/null',
	GIT_CONFIG_NOSYSTEM: '1',
	GIT_AUTHOR_NAME: 'Test',
	GIT_AUTHOR_EMAIL: 'test@example.com',
	GIT_COMMITTER_NAME: 'Test',
	GIT_COMMITTER_EMAIL: 'test@example.com'
};

/**
 * The .env of the installation, with the version of the release it runs: the
 * working tree's .env.example, filled in.
 */
export function envFile(version: string): string {
	return readFileSync(join(root, '.env.example'), 'utf8')
		.replace('AI_VISIBILITY_VERSION=""', `AI_VISIBILITY_VERSION="${version}"`)
		.replace('AI_VISIBILITY_ADDRESS="localhost"', 'AI_VISIBILITY_ADDRESS=visibility.example.com')
		.replace('POSTGRES_PASSWORD=""', "POSTGRES_PASSWORD='letters0and0digits'")
		.replace(
			'BETTER_AUTH_SECRET=""',
			'BETTER_AUTH_SECRET="a secret long enough to sign the sessions"'
		);
}

/** What a release in the test's repository holds, where it differs from the first. */
export interface Release {
	/** Whether its Upgrading section asks for steps of whoever runs the server. */
	asksForSteps?: boolean;
	/** Lines that its .env.example adds. */
	envExample?: string[];
	/** Its bin/upgrade, where it is not the one of the working tree. */
	upgrade?: string;
	/** Whether Docker can pull its image, which it otherwise has already. */
	image?: 'there' | 'pullable' | 'missing';
}

/** What bin/upgrade printed, on standard output and standard error together, and its exit code. */
export interface Outcome {
	output: string;
	code: number | null;
}

export interface Installation {
	/** The installation's folder. */
	folder: string;
	/** Tags a release in the repository that the installation fetches from. */
	release(version: string, release?: Release): Promise<void>;
	/** Runs bin/upgrade with the arguments, with no terminal. */
	upgrade(...args: string[]): Promise<Outcome>;
	/**
	 * Starts bin/upgrade, and kills it and the commands it runs, as a signal
	 * to stop does, once it waits at a command: one of the fake Docker's,
	 * such as `up`, or `git fetch`.
	 */
	upgradeKilledAt(command: string, ...args: string[]): Promise<Outcome>;
	/**
	 * Starts bin/upgrade, and once the fake Docker waits at a command, such as
	 * `up`, kills the bin/upgrade that runs it at once, as SIGKILL does, so
	 * that it can say nothing of what it has done, and then the command.
	 */
	upgradeCutShortAt(command: string, ...args: string[]): Promise<Outcome>;
	/** The fake Docker's state. */
	docker(): Promise<FakeDockerState>;
	/** Changes the fake Docker's state. */
	setDocker(change: Partial<FakeDockerState>): Promise<void>;
	/** The tag that is checked out, or the commit where it is at none. */
	checkout(): Promise<string>;
	/** Runs git in the installation. */
	git(...args: string[]): Promise<string>;
	/** What .env holds. */
	env(): Promise<string>;
	/** The files in backups/, by name, with what each holds and its mode. */
	backups(): Promise<{ name: string; holds: string; mode: number }[]>;
	remove(): Promise<void>;
}

/**
 * Makes an installation of 0.8.0, from the working tree's bin/, compose.yaml,
 * .env.example and .gitignore, whose database holds "the answers".
 */
export async function makeInstallation(): Promise<Installation> {
	const work = await mkdtemp(join(tmpdir(), 'upgrade-'));
	const upstream = join(work, 'upstream');
	const folder = join(work, 'installation');
	const bin = join(work, 'bin');
	const state = join(work, 'docker.json');

	const git = async (cwd: string, ...args: string[]) =>
		(await run('git', args, { cwd, env: { ...process.env, ...gitEnvironment } })).stdout.trim();

	await mkdir(upstream);
	await git(upstream, 'init', '--quiet', '--initial-branch', 'main');
	for (const file of ['bin', 'compose.yaml', '.env.example', '.gitignore']) {
		await cp(join(root, file), join(upstream, file), { recursive: true });
	}
	const changelog = ['# Changelog', '', '## [Unreleased]', ''];
	const writeChangelog = () => writeFile(join(upstream, 'CHANGELOG.md'), changelog.join('\n'));

	const tag = async (version: string) => {
		await git(upstream, 'add', '--all');
		await git(upstream, 'commit', '--quiet', '--allow-empty', '--message', `Release ${version}`);
		await git(upstream, 'tag', `v${version}`);
	};
	changelog.push(
		'## [0.8.0] – 2027-01-01',
		'',
		'### Upgrading',
		'',
		'No step of your own is needed.',
		''
	);
	await writeChangelog();
	await tag('0.8.0');

	await git(work, 'clone', '--quiet', '--branch', 'v0.8.0', upstream, folder);
	await writeFile(join(folder, '.env'), envFile('0.8.0'));

	await mkdir(bin);
	await writeFile(
		join(bin, 'docker'),
		`#!/bin/sh\nexec "${process.execPath}" "${join(root, 'test/fake-docker.ts')}" "$@"\n`
	);
	await chmod(join(bin, 'docker'), 0o755);
	const docker = async () => JSON.parse(await readFile(state, 'utf8')) as FakeDockerState;
	const setDocker = async (change: Partial<FakeDockerState>) =>
		writeFile(state, JSON.stringify({ ...(await docker()), ...change }));
	await writeFile(
		state,
		JSON.stringify({
			images: [`${image}:0.8.0`],
			pullable: [],
			running: '0.8.0',
			database: 'the answers',
			calls: []
		} satisfies FakeDockerState)
	);

	// The file in which a command that waits until it is killed says that it
	// waits, with its process and the one that ran it: the fake Docker's, or
	// git's upload-pack below.
	const hanging = `${state}.hanging`;
	// An upload-pack that waits, for git fetch, which runs it in the repository fetched from.
	await writeFile(
		join(bin, 'hanging-upload-pack'),
		[
			'#!/bin/sh',
			`echo "{\\"pid\\": $$, \\"parent\\": $PPID}" > "${hanging}.part"`,
			`mv "${hanging}.part" "${hanging}"`,
			'exec sleep 600',
			''
		].join('\n')
	);
	await chmod(join(bin, 'hanging-upload-pack'), 0o755);

	const environment = {
		...process.env,
		...gitEnvironment,
		PATH: `${bin}:${process.env.PATH}`,
		FAKE_DOCKER: state
	};

	const start = (args: string[]) => {
		const child = spawn(join(folder, 'bin/upgrade'), args, {
			cwd: folder,
			env: environment,
			stdio: ['ignore', 'pipe', 'pipe'],
			// A group of its own, so that a test can kill it and the commands it runs together.
			detached: true
		});
		let output = '';
		child.stdout.on('data', (chunk) => (output += chunk));
		child.stderr.on('data', (chunk) => (output += chunk));
		const ended = new Promise<Outcome>((resolve) =>
			child.once('close', (code) => resolve({ output, code }))
		);
		return { child, ended };
	};

	/** Starts bin/upgrade with the command made to wait, and gives it once the command waits. */
	const startWaitingAt = async (command: string, args: string[]) => {
		if (command === 'git fetch') {
			await git(folder, 'config', 'remote.origin.uploadpack', join(bin, 'hanging-upload-pack'));
		} else {
			await setDocker({ hangsAt: command });
		}
		const started = start(args);
		while (!existsSync(hanging)) {
			await new Promise((resolve) => setTimeout(resolve, 20));
		}
		const waiting = JSON.parse(await readFile(hanging, 'utf8')) as { pid: number; parent: number };
		return { ...started, waiting };
	};

	/** Waits until bin/upgrade has ended, and makes the command no longer wait. */
	const endWaiting = async (command: string, ended: Promise<Outcome>) => {
		const outcome = await ended;
		await rm(hanging);
		if (command === 'git fetch') {
			await git(folder, 'config', '--unset', 'remote.origin.uploadpack');
		} else {
			await setDocker({ hangsAt: undefined });
		}
		return outcome;
	};

	return {
		folder,

		async release(version, release = {}) {
			// Newest first, after Unreleased.
			changelog.splice(
				4,
				0,
				`## [${version}] – 2027-01-02`,
				'',
				'### Upgrading',
				'',
				release.asksForSteps
					? 'This release asks for steps of your own, below.'
					: 'No step of your own is needed.',
				''
			);
			await writeChangelog();
			if (release.envExample) {
				const example = await readFile(join(upstream, '.env.example'), 'utf8');
				await writeFile(
					join(upstream, '.env.example'),
					`${example}\n${release.envExample.join('\n')}\n`
				);
			}
			const compose = await readFile(join(upstream, 'compose.yaml'), 'utf8');
			await writeFile(
				join(upstream, 'compose.yaml'),
				`${compose}# The compose.yaml of ${version}\n`
			);
			const upgrade = join(upstream, 'bin/upgrade');
			await writeFile(upgrade, release.upgrade ?? (await readFile(join(root, 'bin/upgrade'))));
			await chmod(upgrade, 0o755);
			await tag(version);

			const { images, pullable } = await docker();
			const named = `${image}:${version}`;
			if ((release.image ?? 'there') === 'there') images.push(named);
			if (release.image === 'pullable') pullable.push(named);
			await setDocker({ images, pullable });
		},

		upgrade: (...args) => start(args).ended,

		async upgradeKilledAt(command, ...args) {
			const { child, ended } = await startWaitingAt(command, args);
			process.kill(-child.pid!, 'SIGTERM');
			return endWaiting(command, ended);
		},

		async upgradeCutShortAt(command, ...args) {
			const { ended, waiting } = await startWaitingAt(command, args);
			process.kill(waiting.parent, 'SIGKILL');
			process.kill(waiting.pid, 'SIGTERM');
			return endWaiting(command, ended);
		},

		docker,
		setDocker,

		async checkout() {
			try {
				return await git(folder, 'describe', '--tags', '--exact-match');
			} catch {
				return git(folder, 'rev-parse', 'HEAD');
			}
		},

		git: (...args) => git(folder, ...args),

		env: () => readFile(join(folder, '.env'), 'utf8'),

		async backups() {
			const backups = join(folder, 'backups');
			if (!existsSync(backups)) return [];
			const names = (await readdir(backups)).sort();
			return Promise.all(
				names.map(async (name) => ({
					name,
					holds: await readFile(join(backups, name), 'utf8'),
					mode: (await stat(join(backups, name))).mode & 0o777
				}))
			);
		},

		remove: () => rm(work, { recursive: true, force: true })
	};
}

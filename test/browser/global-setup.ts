import { execFile } from 'node:child_process';
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { connect } from '#lib/server/db/index.ts';
import {
	databaseUrl,
	onServer,
	startDatabaseServer,
	TEMPLATE_DATABASE,
	type DatabaseServer
} from '../database.ts';
import { startPlaybackServer } from './playback-server.ts';
import { handOver } from './run.ts';
import { templates } from './templates.ts';

const root = fileURLToPath(new URL('../..', import.meta.url));

/**
 * Prepares a run of the browser tests: starts PostgreSQL in a container of
 * the run's own, makes the templates in it, and builds the app once, into a
 * folder of the run's own, so that runs in other checkouts or at the same
 * time share nothing. Each worker then runs the built app against a copy of a
 * template (see `test.ts`). It also starts the playback server, which every
 * app asks in place of the providers. Returns the teardown, which stops the
 * container and the playback server, and removes the folder.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
	const folder = await mkdtemp(join(tmpdir(), 'ai-visibility-browser-tests-'));
	const removeFolder = () => rm(folder, { recursive: true, force: true });
	const [started, built] = await Promise.allSettled([startServer(), buildApp(folder)]);
	if (started.status === 'rejected' || built.status === 'rejected') {
		if (started.status === 'fulfilled') await started.value.stop();
		await removeFolder();
		throw started.status === 'rejected' ? started.reason : (built as PromiseRejectedResult).reason;
	}

	const server = started.value;
	const playback = await startPlaybackServer();
	handOver({ serverUrl: server.url, app: built.value, playback: playback.url });
	return async () => {
		await playback.stop();
		await server.stop();
		await removeFolder();
	};
}

/** Starts PostgreSQL, with the migrated database and the templates in it. */
async function startServer(): Promise<DatabaseServer> {
	const server = await startDatabaseServer();
	try {
		await makeTemplates(server.url);
	} catch (error) {
		await server.stop();
		throw error;
	}
	return server;
}

/** Makes each template as a copy of the migrated database, and fills it. */
async function makeTemplates(serverUrl: string): Promise<void> {
	await Promise.all(
		Object.entries(templates).map(async ([name, fill]) => {
			await onServer(serverUrl, `create database "${name}" template "${TEMPLATE_DATABASE}"`);
			const url = databaseUrl(serverUrl, name);
			const db = connect(url);
			try {
				await fill({ url, db });
			} finally {
				// A database cannot be copied while anyone is connected to it.
				await db.$client.end();
			}
		})
	);
}

/**
 * Builds the app with Vite, as `pnpm build` does, into the folder, and gives
 * the path to run with Node. The built app imports its dependencies, which it
 * finds through a link to the project's `node_modules` beside it.
 */
async function buildApp(folder: string): Promise<string> {
	const out = join(folder, 'build');
	await writeFile(join(folder, 'package.json'), JSON.stringify({ type: 'module' }));
	await symlink(join(root, 'node_modules'), join(folder, 'node_modules'), 'junction');
	const givingUpAt = Date.now() + 120_000;
	for (;;) {
		try {
			await promisify(execFile)(
				process.execPath,
				[join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--logLevel', 'warn'],
				{ cwd: root, env: { ...process.env, AI_VISIBILITY_BUILD_DIR: out } }
			);
			return out;
		} catch (error) {
			// Vite builds a project once at a time, since every build of it writes
			// .svelte-kit, so a run started beside another in the same checkout
			// waits for the other's build, for two minutes at most.
			const another = String((error as { stderr?: string }).stderr).includes(
				'Found another Vite build'
			);
			if (!another || Date.now() > givingUpAt) throw error;
			await setTimeout(500);
		}
	}
}

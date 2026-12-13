import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import type { App } from './test.ts';

const cli = fileURLToPath(new URL('../../src/worker/cli.ts', import.meta.url));

/**
 * Runs one of the tool's commands, as whoever runs the server does, with Node
 * from the sources, against the app's database and with the app's address as
 * the installation's public address, and gives what it printed. It has no API
 * keys, so that it asks no provider.
 */
export async function command(app: App, ...args: string[]): Promise<string> {
	const env = Object.fromEntries(
		Object.entries(process.env).filter(([name]) => !/^AI_VISIBILITY_\w+_API_KEY$/.test(name))
	);
	const { stdout } = await promisify(execFile)(process.execPath, [cli, ...args], {
		env: { ...env, DATABASE_URL: app.database.url, ORIGIN: app.url }
	});
	return stdout;
}

/** Runs `link`, and gives the set-up link it printed. */
export async function setUpLink(app: App): Promise<string> {
	const printed = await command(app, 'link');
	return printed.trimEnd().split('\n').at(-1)!;
}

/** Runs `link <email>`, and gives the set-password link it printed. */
export async function passwordLink(app: App, email: string): Promise<string> {
	const printed = await command(app, 'link', email);
	return printed.trimEnd().split('\n').at(-1)!;
}

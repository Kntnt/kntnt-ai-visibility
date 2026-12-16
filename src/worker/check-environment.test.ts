import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// It runs straight from the TypeScript sources, as it does in the image.
const entry = fileURLToPath(new URL('check-environment.ts', import.meta.url));

/** An environment that the app and the worker take, as Compose gives it. */
const valid = {
	DATABASE_URL: 'postgres://postgres:password@postgres:5432/postgres',
	BETTER_AUTH_SECRET: 'a secret long enough to sign the sessions',
	AI_VISIBILITY_ADDRESS: 'visibility.example.com',
	AI_VISIBILITY_HTTPS_PORT: '443'
};

describe('the check of the environment, run alone', () => {
	it('prints nothing and exits with 0 where the environment holds what the service needs, with no database', async () => {
		for (const starter of ['app', 'worker']) {
			expect(await check([starter], valid)).toEqual({ stdout: '', stderr: '', code: 0 });
		}
	});

	it('prints each mistake for the service on a line of its own, and exits with 1', async () => {
		const env = {
			...valid,
			BETTER_AUTH_SECRET: '',
			AI_VISIBILITY_KEY_SECRET: 'too short'
		};

		expect(await check(['app'], env)).toEqual({
			stdout:
				'BETTER_AUTH_SECRET is not set. Make one with openssl rand -base64 32.\n' +
				'AI_VISIBILITY_KEY_SECRET has 9 characters; it needs at least 32. Make one with openssl rand -base64 32.\n',
			stderr: '',
			code: 1
		});
		// The worker needs no BETTER_AUTH_SECRET.
		expect(await check(['worker'], env)).toEqual({
			stdout:
				'AI_VISIBILITY_KEY_SECRET has 9 characters; it needs at least 32. Make one with openssl rand -base64 32.\n',
			stderr: '',
			code: 1
		});
	});

	it('refuses to check for anything but the app or the worker, with exit code 2', async () => {
		for (const args of [[], ['caddy'], ['app', 'worker']]) {
			expect(await check(args, valid)).toEqual({
				stdout: '',
				stderr: 'Name the service whose environment to check: app or worker.\n',
				code: 2
			});
		}
	});
});

/** Runs the check, with only the environment given, and gives what it printed and its exit code. */
function check(
	args: string[],
	env: Record<string, string>
): Promise<{ stdout: string; stderr: string; code: number | null }> {
	const child = spawn(process.execPath, [entry, ...args], {
		env: { PATH: process.env.PATH, ...env }
	});
	let stdout = '';
	let stderr = '';
	child.stdout.on('data', (chunk) => (stdout += chunk));
	child.stderr.on('data', (chunk) => (stderr += chunk));
	return new Promise((resolve) => child.once('close', (code) => resolve({ stdout, stderr, code })));
}

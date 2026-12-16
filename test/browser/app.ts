import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
	allowPrivateVariable,
	checkForReleasesVariable,
	keySecretVariable
} from '../../src/lib/server/env.ts';
import { addressVariable, keyVariable, providers } from '../../src/worker/providers.ts';
import { startCaddy, type RunningCaddy } from './caddy.ts';

/** The built app, running in a process of its own. */
export interface RunningApp {
	/** Its address, such as `http://127.0.0.1:52817`, or Caddy's in front of it. */
	url: string;
	/** What it has logged since it started listening, to standard output and standard error alike. */
	logged(): string;
	/** Stops it. */
	stop(): Promise<void>;
}

/** The app's web server, which runs the build it is given, as the image runs it. */
const server = fileURLToPath(new URL('../../src/server.ts', import.meta.url));

/** How many ports to try, should another process take a free port before the app does. */
const attempts = 5;

/** How the app reaches the providers. */
export interface ProvidersOfApp {
	/** The address of the playback server, which the app asks in place of every provider. */
	playback: string;
	/** The API key of each provider, as `.env` would give it, by the settings' name for it, which names the recording played back. */
	apiKeys: Record<string, string>;
	/** The key secret, as `.env` would give it, which seals the keys entered in Settings; by default none. */
	keySecret?: string;
}

/**
 * How the app is run: behind Caddy or not, whether it allows private
 * destinations, which the tests' fake receiver needs, and whether it tells
 * of a newer release.
 */
export interface AppOptions {
	behindCaddy?: boolean;
	/** By default it does, as `.env` allows them with `AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS`. */
	allowPrivateDestinations?: boolean;
	/** By default it does, as when `.env` leaves out `AI_VISIBILITY_CHECK_FOR_RELEASES`. */
	checkForReleases?: boolean;
}

/**
 * Runs the app built at this path with Node, as the image does, against the
 * database at this URL, on a free port of the machine's own loopback address.
 * It asks the playback server in place of every provider, with the keys and
 * the key secret given, and with none of the API keys, nor the key secret,
 * of the environment the tests run in.
 * Behind Caddy, it is reached through Caddy, as in an installation, rather
 * than directly. It allows private destinations, such as the fake receiver
 * on the machine's own loopback address, unless told not to.
 */
export async function startApp(
	build: string,
	databaseUrl: string,
	reaching: ProvidersOfApp,
	{ behindCaddy = false, allowPrivateDestinations = true, checkForReleases = true }: AppOptions = {}
): Promise<RunningApp> {
	for (let attempt = 1; ; attempt++) {
		const port = await freePort();
		const caddy = behindCaddy ? await startCaddy(port) : undefined;
		try {
			return await startAppOn(port, build, databaseUrl, reaching, caddy, {
				allowPrivateDestinations,
				checkForReleases
			});
		} catch (error) {
			await caddy?.stop();
			if (!(error instanceof PortTaken) || attempt === attempts) throw error;
		}
	}
}

class PortTaken extends Error {}

/**
 * Starts the app on the port, and waits for it to listen. Its address, or
 * Caddy's in front of it, must be known before it starts, since the app is
 * told the address it is reached at.
 */
async function startAppOn(
	port: number,
	build: string,
	databaseUrl: string,
	reaching: ProvidersOfApp,
	caddy: RunningCaddy | undefined,
	{
		allowPrivateDestinations,
		checkForReleases
	}: Required<Pick<AppOptions, 'allowPrivateDestinations' | 'checkForReleases'>>
): Promise<RunningApp> {
	const url = caddy?.url ?? `http://127.0.0.1:${port}`;
	const app = spawn(process.execPath, [server, build], {
		env: {
			...withoutApiKeys(process.env),
			...providersEnvironment(reaching),
			...(allowPrivateDestinations ? { [allowPrivateVariable]: 'true' } : {}),
			// Given either way, whatever the environment the tests run in holds.
			[checkForReleasesVariable]: String(checkForReleases),
			DATABASE_URL: databaseUrl,
			HOST: '127.0.0.1',
			PORT: String(port),
			// The address the app is reached at, which SvelteKit checks a form's origin against.
			ORIGIN: url,
			// Which signs the sessions; a new one for each app.
			BETTER_AUTH_SECRET: randomBytes(32).toString('base64')
		},
		stdio: ['ignore', 'pipe', 'pipe']
	});
	let output = '';
	app.stdout.setEncoding('utf8');
	app.stderr.setEncoding('utf8');
	app.stderr.on('data', (text: string) => (output += text));
	const listening = new Promise<void>((resolve) => {
		app.stdout.on('data', (text: string) => {
			output += text;
			// The app's web server says so once it listens.
			if (output.includes('info app: Konzilo AI Visibility')) resolve();
		});
	});
	const exited = once(app, 'exit').then(() => {
		const message = `The app did not start on port ${port}:\n${output}`;
		throw output.includes('EADDRINUSE') ? new PortTaken(message) : new Error(message);
	});
	await Promise.race([listening, exited]);
	// What the app logs from now on is kept for the tests to read. Its
	// warnings and errors, such as one that a test caused, also go to the
	// test's output; its other lines do not.
	exited.catch(() => {});
	let logged = '';
	app.stdout.removeAllListeners('data').on('data', (text: string) => (logged += text));
	app.stderr.removeAllListeners('data').on('data', (text: string) => (logged += text));
	app.stderr.pipe(process.stderr, { end: false });

	return {
		url,
		logged: () => logged,
		async stop() {
			await caddy?.stop();
			if (app.exitCode !== null || app.signalCode !== null) return;
			// SIGKILL, since the app keeps running after SIGTERM for as long as its
			// connections to the database are open, and holds nothing to save.
			app.kill('SIGKILL');
			await once(app, 'exit');
		}
	};
}

/**
 * The environment, with no API key of any provider in it, no key secret, and
 * nothing that allows private destinations.
 */
function withoutApiKeys(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	return Object.fromEntries(
		Object.entries(env).filter(
			([name]) =>
				!/^AI_VISIBILITY_\w+_API_KEY$/.test(name) &&
				name !== keySecretVariable &&
				name !== allowPrivateVariable
		)
	);
}

/** The variables that send each provider's calls to the playback server, with the keys and the key secret given. */
function providersEnvironment({
	playback,
	apiKeys,
	keySecret
}: ProvidersOfApp): Record<string, string> {
	const variables: Record<string, string> = {};
	if (keySecret !== undefined) variables[keySecretVariable] = keySecret;
	for (const provider of Object.keys(providers)) {
		variables[addressVariable(provider)] = `${playback}/${provider}`;
		if (provider in apiKeys) variables[keyVariable(provider)] = apiKeys[provider];
	}
	return variables;
}

/** A port that no process listens on now, as the system chooses one. */
async function freePort(): Promise<number> {
	const server = createServer();
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const { port } = server.address() as AddressInfo;
	server.close();
	await once(server, 'close');
	return port;
}

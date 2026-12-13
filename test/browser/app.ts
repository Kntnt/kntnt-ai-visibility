import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type AddressInfo } from 'node:net';
import { startCaddy, type RunningCaddy } from './caddy.ts';

/** The built app, running in a process of its own. */
export interface RunningApp {
	/** Its address, such as `http://127.0.0.1:52817`, or Caddy's in front of it. */
	url: string;
	/** Stops it. */
	stop(): Promise<void>;
}

/** How many ports to try, should another process take a free port before the app does. */
const attempts = 5;

/**
 * Runs the app built at this path with Node, as the image does, against the
 * database at this URL, on a free port of the machine's own loopback address.
 * Behind Caddy, it is reached through Caddy, as in an installation, rather
 * than directly.
 */
export async function startApp(
	build: string,
	databaseUrl: string,
	{ behindCaddy = false } = {}
): Promise<RunningApp> {
	for (let attempt = 1; ; attempt++) {
		const port = await freePort();
		const caddy = behindCaddy ? await startCaddy(port) : undefined;
		try {
			return await startAppOn(port, build, databaseUrl, caddy);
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
	caddy: RunningCaddy | undefined
): Promise<RunningApp> {
	const url = caddy?.url ?? `http://127.0.0.1:${port}`;
	const app = spawn(process.execPath, [build], {
		env: {
			...process.env,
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
			// adapter-node says so once the server listens.
			if (output.includes('Listening on')) resolve();
		});
	});
	const exited = once(app, 'exit').then(() => {
		const message = `The app did not start on port ${port}:\n${output}`;
		throw output.includes('EADDRINUSE') ? new PortTaken(message) : new Error(message);
	});
	await Promise.race([listening, exited]);
	// What the app writes from now on, such as an error that a test caused,
	// goes to the test's output; what it prints, such as its log, does not.
	exited.catch(() => {});
	app.stdout.removeAllListeners('data').resume();
	app.stderr.removeAllListeners('data').pipe(process.stderr, { end: false });

	return {
		url,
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

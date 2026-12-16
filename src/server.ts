// The app's web server, in place of the one that SvelteKit's adapter-node
// builds, round the handler that it builds: `node src/server.ts [<build>]`,
// with the build in `build` unless given. It checks the environment and gives
// SvelteKit the installation's public address as ORIGIN, before any of
// SvelteKit's code runs; gives every response the tool's security headers,
// the static files and SvelteKit's own refusals among them, which the hooks
// never see; and writes the app's start line, through the log module, once it
// listens, on HOST and PORT, 0.0.0.0 and 3000 unless given.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { publicAddress, refuseMistakes } from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';
import { release } from '#lib/server/release.ts';
import { securityHeaders } from '#lib/server/security.ts';

/** The handler that adapter-node builds, which serves the static files and passes the rest to SvelteKit. */
type Handler = (request: IncomingMessage, response: ServerResponse, next: () => void) => void;

/** How long the requests under way may take to finish once the app is told to stop, in milliseconds: as long as Docker waits. */
const stopWithin = 10_000;

await refuseMistakes('app');
const address = publicAddress();
if (address) process.env.ORIGIN = address;

const build = resolve(process.argv[2] ?? 'build');
const { handler } = (await import(pathToFileURL(`${build}/handler.js`).href)) as {
	handler: Handler;
};
const headers = Object.entries(
	securityHeaders({ https: process.env.ORIGIN?.startsWith('https:') ?? false })
);

const server = createServer((request, response) => {
	// A page's own policy, with the nonces of its scripts, replaces this one.
	for (const [name, value] of headers) response.setHeader(name, value);
	handler(request, response, () => {
		response.statusCode = 404;
		response.end();
	});
});

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 3000);
server.listen(port, host, () => log.info('app', `${release()} started`));

/** Takes no more requests, and exits once those under way have finished, or the time to finish them has passed. */
function stop() {
	server.close(() => process.exit(0));
	server.closeIdleConnections();
	setTimeout(() => process.exit(0), stopWithin).unref();
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);

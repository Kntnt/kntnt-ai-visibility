import { readFile } from 'node:fs/promises';
import { GenericContainer, TestContainers, Wait } from 'testcontainers';
import { containersLinked } from './network.ts';

/** Caddy, running in front of the app as in an installation. */
export interface RunningCaddy {
	/** The address it serves the app at, such as `https://localhost:52817`. */
	url: string;
	/** Stops it, and removes its container. */
	stop(): Promise<void>;
}

const root = new URL('../../', import.meta.url);

/**
 * Starts Caddy in a container of its own, from the image that compose.yaml
 * runs and with the tool's Caddyfile, in front of the app that will listen on
 * this port of the machine. It serves `localhost` with HTTPS, from a
 * certificate authority of its own that no browser trusts, as it does for an
 * installation at that address. Its port is a free one that Docker picks.
 *
 * The app runs on the machine and Caddy in Docker, so the Caddyfile's
 * upstream, the app's container, becomes the port of the machine, which
 * Testcontainers makes reachable from containers.
 */
export async function startCaddy(appPort: number): Promise<RunningCaddy> {
	const caddyfile = await readFile(new URL('Caddyfile', root), 'utf8');
	const upstream = 'reverse_proxy app:3000';
	if (!caddyfile.includes(upstream)) throw new Error(`The Caddyfile has no "${upstream}".`);
	const compose = await readFile(new URL('compose.yaml', root), 'utf8');
	const image = /^\s+image: (caddy:\S+)$/m.exec(compose)?.[1];
	if (!image) throw new Error('compose.yaml names no image of Caddy.');

	await TestContainers.exposeHostPorts(appPort);
	const container = await new GenericContainer(image)
		.withEnvironment({ AI_VISIBILITY_ADDRESS: 'localhost' })
		.withCopyContentToContainer([
			{
				content: caddyfile.replace(
					upstream,
					`reverse_proxy host.testcontainers.internal:${appPort}`
				),
				target: '/etc/caddy/Caddyfile'
			}
		])
		.withExposedPorts(443)
		.withWaitStrategy(Wait.forLogMessage(/serving initial configuration/))
		.start();
	// Caddy is ready before its container's link, and that of the container
	// that makes the app's port reachable, have their addresses, which would
	// fail the first page a test loads through it.
	await containersLinked();
	return {
		url: `https://localhost:${container.getMappedPort(443)}`,
		async stop() {
			await container.stop();
		}
	};
}

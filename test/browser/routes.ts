import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { handedOver } from './run.ts';

/** A route of the built app: a page, with its actions, or an endpoint, or both. */
export interface Route {
	/** Its id, the path of its folder in `src/routes`, such as `/(tool)/settings`. */
	id: string;
	/** An address that it answers, with a value for each of its parameters, such as `/settings`. */
	address: string;
	page: boolean;
	endpoint: boolean;
}

/** What the app lists in the manifest that SvelteKit builds, as far as the tests read it. */
interface Manifest {
	assets: Set<string>;
	client: { start: string };
	routes: { id: string; pattern: RegExp; page: object | null; endpoint: object | null }[];
}

/**
 * The routes of the app that the run has built, and the addresses of its
 * static files, the client's script among them, as the app lists them in
 * the manifest that SvelteKit builds for it.
 */
export async function builtApp(): Promise<{ routes: Route[]; files: string[] }> {
	const file = join(handedOver().app, 'server', 'manifest.js');
	const { manifest } = (await import(pathToFileURL(file).href)) as { manifest: Manifest };
	return {
		routes: manifest.routes.map(({ id, pattern, page, endpoint }) => ({
			id,
			address: addressOf(id, pattern),
			page: page !== null,
			endpoint: endpoint !== null
		})),
		files: [...manifest.assets, manifest.client.start].map((path) => `/${path}`)
	};
}

/**
 * An address of the route with the id, without its groups, such as
 * `(tool)`, and with a value for each parameter that its pattern takes.
 */
function addressOf(id: string, pattern: RegExp): string {
	for (const value of ['x', '1']) {
		const segments = id
			.split('/')
			.filter((segment) => segment && !/^\(.+\)$/.test(segment))
			.map((segment) => segment.replace(/\[\[[^\]]+\]\]/g, '').replace(/\[[^\]]+\]/g, value))
			.filter(Boolean);
		const address = `/${segments.join('/')}`;
		if (pattern.test(address)) return address;
	}
	throw new Error(`No address found for the route ${id}.`);
}

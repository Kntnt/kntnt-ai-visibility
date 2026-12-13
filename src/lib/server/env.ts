/**
 * Reads a required environment variable. Server code that the worker shares
 * with the app reads its configuration from `process.env`, never from
 * `$app/env/private`, which exists only inside SvelteKit (ADR 0001).
 */
export function requireEnv(name: string): string {
	const value = process.env[name];
	if (!value) throw new Error(`The environment variable ${name} is not set.`);
	return value;
}

/**
 * The installation's public address, such as https://visibility.example.com,
 * which the links that `link` prints are built from, and which SvelteKit and
 * Better Auth check a request's origin against. It is `ORIGIN` where that is
 * set, as in development and in the tests. Otherwise it is made from what
 * Compose gives the app and the worker: `AI_VISIBILITY_ADDRESS`, with the
 * HTTPS port where that is not 443. The port may have the host's IP before
 * it, such as 127.0.0.1:8443, which Compose cannot take off by itself.
 */
export function publicAddress(): string | undefined {
	const { ORIGIN, AI_VISIBILITY_ADDRESS: address, AI_VISIBILITY_HTTPS_PORT: binding } = process.env;
	if (ORIGIN) return ORIGIN;
	if (!address) return undefined;
	const port = binding?.split(':').at(-1) || '443';
	return port === '443' ? `https://${address}` : `https://${address}:${port}`;
}

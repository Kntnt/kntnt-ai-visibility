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

// The environment of the app, the worker and the commands, as `.env` and
// Compose give it: one module checks it before anything else starts, and
// gives every mistake at once, so that one edit of `.env` puts them right.
import { log } from './log.ts';

/** The environment, as `process.env` gives it. */
export type Environment = Record<string, string | undefined>;

/**
 * What starts with the environment: the app, the worker, a command or
 * `migrate`, each of which needs its own variables.
 */
export type Starter = 'app' | 'worker' | 'command' | 'migrate';

/** The environment variable that holds the key secret, which seals the API keys and the destinations' secrets. */
export const keySecretVariable = 'AI_VISIBILITY_KEY_SECRET';

/**
 * The environment variable that allows http, and addresses in the server's
 * own network, for the destinations, for testing, or for whoever runs a
 * receiver beside the tool.
 */
export const allowPrivateVariable = 'AI_VISIBILITY_ALLOW_PRIVATE_DESTINATIONS';

/** The fewest characters that a secret may have. */
const shortestSecret = 32;

/** An address of the database, as an example. */
const exampleDatabase = 'postgres://postgres:password@localhost:5432/postgres';

/**
 * The mistakes in the environment of the app, the worker or a command, each
 * as a line for whoever runs the tool that names the variable, says what is
 * wrong and says what to do; none where it holds what it needs. A line never
 * holds a secret or the database's address, which holds its password. An
 * empty variable, as Compose gives one that is not set, is not set.
 *
 * Each needs the database's address, which is all that `migrate` needs. The
 * app needs `BETTER_AUTH_SECRET`,
 * which signs the sessions, and the public address, which the worker and
 * the commands need only for `link`, which says so itself. Where they are
 * set, the public address and the HTTPS port must be right, the key secret
 * long enough, and whether private destinations are allowed, and whether
 * the worker asks GitHub for newer releases, must be said in a value that
 * the tool takes.
 */
export function mistakesIn(env: Environment, starter: Starter): string[] {
	const others =
		starter === 'migrate'
			? []
			: [
					starter === 'app' ? authSecretMistake(env.BETTER_AUTH_SECRET) : undefined,
					...publicAddressMistakes(env, starter),
					keySecretMistake(env[keySecretVariable]),
					allowPrivateMistake(env[allowPrivateVariable]),
					checkForReleasesMistake(env[checkForReleasesVariable])
				];
	return [databaseMistake(env.DATABASE_URL), ...others].filter((mistake) => mistake !== undefined);
}

function databaseMistake(url: string | undefined): string | undefined {
	if (!url)
		return `DATABASE_URL is not set. Set it to the database's address, such as ${exampleDatabase}.`;
	if (databaseHost(url) !== undefined) return undefined;
	return (
		`DATABASE_URL is no address of a PostgreSQL database, such as ${exampleDatabase}. ` +
		'Where Compose makes it, give POSTGRES_PASSWORD letters and digits only.'
	);
}

/**
 * The host of the database at the address, with its port where the address
 * gives one, such as `postgres:5432`, which names it without its password;
 * or nothing where the address is no PostgreSQL database's.
 */
export function databaseHost(url: string): string | undefined {
	try {
		const parsed = new URL(url);
		if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname) {
			return undefined;
		}
		return parsed.host;
	} catch {
		return undefined;
	}
}

function authSecretMistake(secret: string | undefined): string | undefined {
	if (!secret) return 'BETTER_AUTH_SECRET is not set. Make one with openssl rand -base64 32.';
	return shortSecretMistake('BETTER_AUTH_SECRET', secret);
}

/**
 * What is wrong with the public address: `ORIGIN` where it is set, as in
 * development, and otherwise `AI_VISIBILITY_ADDRESS` and the HTTPS port,
 * which Compose gives.
 */
function publicAddressMistakes(env: Environment, starter: Starter): (string | undefined)[] {
	const { ORIGIN: origin, AI_VISIBILITY_ADDRESS: address, AI_VISIBILITY_HTTPS_PORT: port } = env;
	if (origin) {
		return [
			isOrigin(origin)
				? undefined
				: `ORIGIN is "${origin}"; it needs an address with http:// or https:// and no path, such as http://localhost:5173.`
		];
	}
	return [
		!address
			? starter === 'app'
				? 'AI_VISIBILITY_ADDRESS is not set. Set it to the address that the tool is served at, such as visibility.example.com.'
				: undefined
			: isHostName(address)
				? undefined
				: `AI_VISIBILITY_ADDRESS is "${address}"; it needs the host name alone, such as visibility.example.com.`,
		!port || isPortBinding(port)
			? undefined
			: `AI_VISIBILITY_HTTPS_PORT is "${port}"; it needs a port, such as 443, or 127.0.0.1:8443 to keep it to the machine.`
	];
}

/** Whether the text is an origin, an address with http or https and no path, such as `http://localhost:5173`. */
function isOrigin(text: string): boolean {
	try {
		const { protocol, username, password, pathname, search, hash } = new URL(text);
		return (
			['http:', 'https:'].includes(protocol) &&
			!username &&
			!password &&
			pathname === '/' &&
			!search &&
			!hash
		);
	} catch {
		return false;
	}
}

/** Whether the text is a host name alone, such as `visibility.example.com` or `localhost`. */
function isHostName(text: string): boolean {
	try {
		return new URL(`https://${text}`).host === text.toLowerCase();
	} catch {
		return false;
	}
}

/** Whether the text is a port, from 1 to 65535, with the host's IP before it or not, as Compose publishes one. */
function isPortBinding(text: string): boolean {
	const port = text.split(':').at(-1)!;
	return /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535;
}

/**
 * What is wrong with the key secret, if anything: it is optional, but one
 * shorter than 32 characters is refused.
 */
export function keySecretMistake(secret: string | undefined): string | undefined {
	return secret ? shortSecretMistake(keySecretVariable, secret) : undefined;
}

function shortSecretMistake(variable: string, secret: string): string | undefined {
	if (secret.length >= shortestSecret) return undefined;
	return `${variable} has ${secret.length} characters; it needs at least ${shortestSecret}. Make one with openssl rand -base64 32.`;
}

/** The values of a yes-or-no variable that say yes, and those that say no, in any case. */
const yesValues = ['true', '1', 'yes'];
const noValues = ['false', '0', 'no'];

/**
 * What a yes-or-no variable says, with the spaces around it left out:
 * `yes` for `true`, `1` or `yes`, and `no` for `false`, `0` or `no`, in any
 * case; `unset` where it is not set or empty, as Compose gives one not set;
 * and `other` for any other value, which the check of the environment refuses.
 */
function yesOrNo(value: string | undefined): 'yes' | 'no' | 'unset' | 'other' {
	const given = value?.trim().toLowerCase();
	if (!given) return 'unset';
	if (yesValues.includes(given)) return 'yes';
	if (noValues.includes(given)) return 'no';
	return 'other';
}

/**
 * The mistake in a yes-or-no variable, where its value is none that it
 * takes, with what to set it to, such as `Set it to true, 1 or yes to …`.
 */
function yesOrNoMistake(
	variable: string,
	value: string | undefined,
	setTo: string
): string | undefined {
	if (yesOrNo(value) !== 'other') return undefined;
	return `${variable} is "${value}", which it doesn't take. ${setTo}, or leave it out.`;
}

/**
 * Whether the environment allows http and private addresses for the
 * destinations: `true`, `1` or `yes`, in any case. Anything else, as
 * `false`, `0`, `no` or nothing, doesn't; the check of the environment
 * refuses a value that is none of them.
 */
export function allowsPrivateDestinations(env: Environment): boolean {
	return yesOrNo(env[allowPrivateVariable]) === 'yes';
}

function allowPrivateMistake(value: string | undefined): string | undefined {
	return yesOrNoMistake(
		allowPrivateVariable,
		value,
		'Set it to true, 1 or yes to allow private destinations'
	);
}

/**
 * The environment variable that switches off the worker's daily question to
 * GitHub about the latest release, and the notice of a newer one in Status
 * and `status`.
 */
export const checkForReleasesVariable = 'AI_VISIBILITY_CHECK_FOR_RELEASES';

/**
 * Whether the worker asks GitHub for the latest release, and Status and
 * `status` tell of a newer one: unless `false`, `0` or `no`, in any case,
 * switches it off. Not set, it is on; the check of the environment refuses
 * a value that is none of those it takes.
 */
export function checksForReleases(env: Environment): boolean {
	return yesOrNo(env[checkForReleasesVariable]) !== 'no';
}

function checkForReleasesMistake(value: string | undefined): string | undefined {
	return yesOrNoMistake(
		checkForReleasesVariable,
		value,
		'Set it to false, 0 or no to stop the worker asking GitHub for newer releases'
	);
}

/**
 * Refuses to start the app, the worker or `migrate` where its environment has
 * a mistake: logs each mistake, and exits with an error, with no stack trace.
 */
export async function refuseMistakes(starter: Exclude<Starter, 'command'>): Promise<void> {
	const mistakes = mistakesIn(process.env, starter);
	if (mistakes.length === 0) return;
	for (const mistake of mistakes) log.error(starter, mistake);
	await exitOnceWritten(1);
}

/**
 * Exits with the code once all that the process has written to standard
 * output and standard error is written, which to a pipe on some systems
 * happens later than the write.
 */
export async function exitOnceWritten(code: number): Promise<never> {
	await Promise.all(
		[process.stdout, process.stderr].map(
			(stream) => new Promise<void>((resolve) => stream.write('', () => resolve()))
		)
	);
	process.exit(code);
}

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

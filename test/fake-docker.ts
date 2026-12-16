// A fake of Docker, for the tests of bin/upgrade: `node test/fake-docker.ts
// <docker's arguments>`, which test/upgrade.ts puts on the PATH as `docker`.
// It answers the commands that bin/upgrade, bin/backup and bin/restore run,
// from an installation's state, which it keeps in the JSON file that
// FAKE_DOCKER names: the images it has, the release that runs and what the
// database holds, so that a test can see what an upgrade did to them.
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** An installation, as the fake keeps it. */
export interface FakeDockerState {
	/** The images that Docker has, such as `ghcr.io/konzilo/konzilo-ai-visibility:0.8.0`. */
	images: string[];
	/** The images that can be pulled. */
	pullable: string[];
	/** The version of the release that runs, by the image of its services. */
	running: string;
	/**
	 * The release that `status` names on its first line in each version's
	 * image, such as `Konzilo AI Visibility 0.8.5` or `An Earlier Name 0.8.0`,
	 * where it is not `Konzilo AI Visibility` and the version itself.
	 */
	names?: Record<string, string>;
	/** What the database holds. */
	database: string;
	/** The mistakes that each version's check of the environment finds, for each service. */
	mistakes?: Record<string, { app?: string[]; worker?: string[] }>;
	/** Compose's refusal of the compose.yaml and .env, as when a required variable is missing. */
	refusal?: string;
	/** The versions whose `migrate` fails, after changing the database. */
	failing?: string[];
	/** Whether pg_dump fails. */
	dumpFails?: boolean;
	/** The command after `docker compose` at which the fake waits until it is killed, such as `up`. */
	hangsAt?: string;
	/** The lines that the services of each version logged, by service. */
	logged?: Record<string, Record<string, string[]>>;
	/** The version of the release whose `migrate` last ran, which the service's container is of. */
	migrated?: string;
	/** The commands that the fake was given, for a test to read. */
	calls: string[];
}

const image = 'ghcr.io/konzilo/konzilo-ai-visibility';
const stateFile = process.env.FAKE_DOCKER!;
const state = JSON.parse(readFileSync(stateFile, 'utf8')) as FakeDockerState;
const args = process.argv.slice(2);
// A compose file by the line that the tests end it with, such as the
// compose.yaml of a release.
state.calls.push(
	args.map((arg, i) => (args[i - 1] === '--file' ? `<${composeFileOf(arg)}>` : arg)).join(' ')
);
writeFileSync(stateFile, JSON.stringify(state, null, '\t'));

// Compose's own options come before its command.
let folder = process.cwd();
let next = 1;
if (args[0] === 'compose') {
	for (; next < args.length && args[next].startsWith('-'); next += 2) {
		if (args[next] === '--project-directory') folder = args[next + 1];
	}
}
const [command, ...rest] = args[0] === 'compose' ? args.slice(next) : args;

if (state.hangsAt === (args[0] === 'image' ? 'image inspect' : command)) {
	// Says that it waits, with its process and the one that ran it, and waits until it is killed.
	writeFileSync(
		`${stateFile}.hanging.part`,
		JSON.stringify({ pid: process.pid, parent: process.ppid })
	);
	renameSync(`${stateFile}.hanging.part`, `${stateFile}.hanging`);
	setInterval(() => {}, 1000);
} else {
	const code = answer();
	writeFileSync(stateFile, JSON.stringify(state, null, '\t'));
	process.exitCode = code;
}

/** Does what Docker would, to the state, and gives Docker's exit code. */
function answer(): number {
	if (args[0] === 'image' && args[1] === 'inspect') {
		if (state.images.includes(args[2])) return 0;
		console.error(`Error: No such image: ${args[2]}`);
		return 1;
	}
	if (args[0] === 'pull') {
		const name = args.at(-1)!;
		if (!state.pullable.includes(name)) {
			console.error(`Error response from daemon: manifest for ${name} not found: manifest unknown`);
			return 1;
		}
		state.images.push(name);
		return 0;
	}
	if (args[0] === 'compose') return compose();
	console.error(`The fake Docker doesn't know docker ${args.join(' ')}.`);
	return 1;
}

function compose(): number {
	const version = composeVersion(folder);
	if (state.refusal && ['config', 'run', 'up'].includes(command)) {
		console.error(state.refusal);
		return 1;
	}
	switch (command) {
		case 'config':
			return 0;
		case 'run': {
			const [service] = operands(rest, []);
			const mistakes = state.mistakes?.[version]?.[service as 'app' | 'worker'] ?? [];
			for (const mistake of mistakes) console.log(mistake);
			return mistakes.length > 0 ? 1 : 0;
		}
		case 'exec':
			return exec();
		case 'up':
			state.migrated = version;
			if (state.failing?.includes(version)) {
				state.database = `${state.database}, changed by ${version}'s failed migration`;
				console.error('service "migrate" didn\'t complete successfully: exit 1');
				return 1;
			}
			state.running = version;
			return 0;
		case 'stop':
			return 0;
		case 'ps':
			console.log(`migrate ${image}:${state.migrated ?? state.running}`);
			console.log(`app ${image}:${state.running}`);
			console.log(`worker ${image}:${state.running}`);
			return 0;
		case 'logs':
			for (const service of operands(rest, [])) {
				const ran = service === 'migrate' ? (state.migrated ?? state.running) : state.running;
				for (const line of state.logged?.[ran]?.[service] ?? []) console.log(line);
			}
			return 0;
	}
	console.error(`The fake Docker doesn't know docker ${args.join(' ')}.`);
	return 1;
}

function exec(): number {
	const [service, ...words] = operands(rest, ['--env']);
	const program = words.join(' ');
	if (service === 'postgres' && program.startsWith('pg_dump')) {
		if (state.dumpFails) {
			console.error('pg_dump: error: connection to server failed');
			return 1;
		}
		process.stdout.write(`PGDMP ${state.database}`);
		return 0;
	}
	if (service === 'postgres' && program.startsWith('pg_restore')) {
		const dump = readFileSync(0, 'utf8');
		if (!dump.startsWith('PGDMP ')) {
			console.error('pg_restore: error: input file does not appear to be a valid archive');
			return 1;
		}
		state.database = dump.slice('PGDMP '.length);
		return 0;
	}
	if (service === 'postgres') return 0;
	if (service === 'worker' && program === 'node src/worker/cli.ts status') {
		console.log(state.names?.[state.running] ?? `Konzilo AI Visibility ${state.running}`);
		console.log('Organisation: Example Ltd (example)');
		return 0;
	}
	console.error(`The fake Docker can't run ${program} in ${service}.`);
	return 1;
}

/** The arguments from the first that is neither an option that takes a value, given, nor a flag. */
function operands(from: string[], withValue: string[]): string[] {
	for (let i = 0; i < from.length; i++) {
		if (withValue.includes(from[i])) i++;
		else if (!from[i].startsWith('-')) return from.slice(i);
	}
	return [];
}

/** The version that Compose runs: the shell's AI_VISIBILITY_VERSION, else that in .env. */
function composeVersion(folder: string): string {
	if (process.env.AI_VISIBILITY_VERSION) return process.env.AI_VISIBILITY_VERSION;
	const env = join(folder, '.env');
	const line = existsSync(env)
		? readFileSync(env, 'utf8')
				.split('\n')
				.findLast((l) => l.startsWith('AI_VISIBILITY_VERSION='))
		: undefined;
	return (line ?? '').slice('AI_VISIBILITY_VERSION='.length).replace(/^"(.*)"$/, '$1');
}

/** What the compose file is, by the line that the tests end it with, such as `# The compose.yaml of 0.9.0`. */
function composeFileOf(file: string): string {
	const last = readFileSync(file, 'utf8').trimEnd().split('\n').at(-1) ?? '';
	return last.replace(/^# The /, '');
}

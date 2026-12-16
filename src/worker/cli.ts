// The commands' entry point: `node src/worker/cli.ts <command> [arguments]`,
// or `pnpm cli <command> [arguments]`, which loads .env first.
import { pipeline } from 'node:stream/promises';
import type { PgBoss } from 'pg-boss';
import { systemClock } from '#lib/server/clock.ts';
import { connect, reasonOf, type Database } from '#lib/server/db/index.ts';
import { databaseProblem } from '#lib/server/db/migrate.ts';
import {
	allowsPrivateDestinations,
	checksForReleases,
	mistakesIn,
	publicAddress,
	requireEnv
} from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';
import { attemptTimeout } from './calls.ts';
import { CommandError, type Command } from './command.ts';
import { check } from './commands/check.ts';
import { exportCommand } from './commands/export.ts';
import { importSettings } from './commands/import.ts';
import { link } from './commands/link.ts';
import { metrics } from './commands/metrics.ts';
import { run } from './commands/run.ts';
import { settings } from './commands/settings.ts';
import { status } from './commands/status.ts';
import { keySourceFrom } from './keys.ts';
import { providers } from './providers.ts';
import { startBoss } from './queue.ts';

const commands: Record<string, Command> = {
	check,
	export: exportCommand,
	import: importSettings,
	link,
	metrics,
	run,
	settings,
	status
};

const [name, ...args] = process.argv.slice(2);
const command = name === undefined ? undefined : commands[name];
// Every mistake in the environment, which a command names at once, a line each.
const mistakes = mistakesIn(process.env, 'command');

if (!command) {
	const known = `The commands are: ${Object.keys(commands).join(', ')}.`;
	console.error(
		name === undefined ? `Name a command. ${known}` : `There is no command "${name}". ${known}`
	);
	process.exitCode = 1;
} else if (mistakes.length > 0) {
	for (const mistake of mistakes) console.error(mistake);
	process.exitCode = 1;
} else {
	const url = requireEnv('DATABASE_URL');
	const keys = keySourceFrom(process.env);
	// Everything the command does is inside its handling of errors, starting
	// the queue among it, so that any error is one line.
	let db: Database | undefined;
	let boss: PgBoss | undefined;
	try {
		const problem = await databaseProblem(url);
		if (problem) throw new CommandError(problem);
		db = connect(url);
		boss = await startBoss(url, providers, { worker: false, log });
		await command(
			{
				db,
				boss,
				// What the command prints is its output, and no line of the log.
				print: (line) => console.log(line),
				// Standard output stays open for what is printed after the file.
				write: (file) => pipeline(file, process.stdout, { end: false }),
				toTerminal: process.stdout.isTTY === true,
				log,
				clock: systemClock,
				providers,
				keys,
				attemptTimeout,
				allowPrivateDestinations: allowsPrivateDestinations(process.env),
				checkForReleases: checksForReleases(process.env),
				publicAddress: publicAddress()
			},
			args
		);
	} catch (error) {
		// A command's own error says what is wrong; any other is named as one,
		// by the database's own message where the database failed.
		console.error(error instanceof CommandError ? error.message : `Error: ${reasonOf(error)}`);
		process.exitCode = 1;
	} finally {
		// What closing fails at changes nothing of what the command did.
		await boss?.stop().catch(() => {});
		await db?.$client.end().catch(() => {});
	}
}

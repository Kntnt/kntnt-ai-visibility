// The commands' entry point: `node src/worker/cli.ts <command> [arguments]`,
// or `pnpm cli <command> [arguments]`, which loads .env first.
import { pipeline } from 'node:stream/promises';
import { systemClock } from '#lib/server/clock.ts';
import { connect } from '#lib/server/db/index.ts';
import { publicAddress, requireEnv } from '#lib/server/env.ts';
import { log } from '#lib/server/log.ts';
import { attemptTimeout } from './calls.ts';
import { allowsPrivateDestinations } from './destinations/address.ts';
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

if (!command) {
	const known = `The commands are: ${Object.keys(commands).join(', ')}.`;
	console.error(
		name === undefined ? `Name a command. ${known}` : `There is no command "${name}". ${known}`
	);
	process.exitCode = 1;
} else {
	const url = requireEnv('DATABASE_URL');
	const keys = keySourceFrom(process.env);
	const db = connect(url);
	const boss = await startBoss(url, providers, { worker: false, log });
	try {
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
				publicAddress: publicAddress()
			},
			args
		);
	} catch (error) {
		if (!(error instanceof CommandError)) throw error;
		console.error(error.message);
		process.exitCode = 1;
	} finally {
		await boss.stop();
		await db.$client.end();
	}
}

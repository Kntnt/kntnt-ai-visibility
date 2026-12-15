// The commands' entry point: `node src/worker/cli.ts <command> [arguments]`,
// or `pnpm cli <command> [arguments]`, which loads .env first.
import { systemClock } from '#lib/server/clock.ts';
import { connect } from '#lib/server/db/index.ts';
import { publicAddress, requireEnv } from '#lib/server/env.ts';
import { attemptTimeout } from './calls.ts';
import { allowsPrivateDestinations } from './destinations/address.ts';
import { CommandError, type Command } from './command.ts';
import { check } from './commands/check.ts';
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
	const boss = await startBoss(url, providers, { worker: false });
	try {
		const print = (line: string) => console.log(line);
		await command(
			{
				db,
				boss,
				print,
				log: print,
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

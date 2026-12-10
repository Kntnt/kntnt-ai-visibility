// The commands' entry point: `node src/worker/cli.ts <command> [arguments]`,
// or `pnpm cli <command> [arguments]`, which loads .env first.
import { connect } from '#lib/server/db/index.ts';
import { requireEnv } from '#lib/server/env.ts';
import { CommandError, type Command } from './command.ts';
import { status } from './commands/status.ts';

const commands: Record<string, Command> = { status };

const [name, ...args] = process.argv.slice(2);
const command = name === undefined ? undefined : commands[name];

if (!command) {
	const known = `The commands are: ${Object.keys(commands).join(', ')}.`;
	console.error(
		name === undefined ? `Name a command. ${known}` : `There is no command "${name}". ${known}`
	);
	process.exitCode = 1;
} else {
	const db = connect(requireEnv('DATABASE_URL'));
	try {
		await command({ db, print: (line) => console.log(line) }, args);
	} catch (error) {
		if (!(error instanceof CommandError)) throw error;
		console.error(error.message);
		process.exitCode = 1;
	} finally {
		await db.$client.end();
	}
}

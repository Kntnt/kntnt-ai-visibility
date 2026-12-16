// The check of the environment alone, which bin/upgrade runs from a new
// release's image, before it switches to it: `node
// src/worker/check-environment.ts <app|worker>`, in a container of the
// service, with the environment that the release's compose.yaml gives it. It
// needs no database. It prints each mistake that the service would refuse to
// start with, a line each, as the service logs them, and exits with 1 where
// there is one, and with 0, printing nothing, where there is none.
import { mistakesIn } from '#lib/server/env.ts';

const services = ['app', 'worker'] as const;
const args = process.argv.slice(2);
const service = services.find((name) => args.length === 1 && args[0] === name);

if (!service) {
	console.error('Name the service whose environment to check: app or worker.');
	process.exitCode = 2;
} else {
	const mistakes = mistakesIn(process.env, service);
	for (const mistake of mistakes) console.log(mistake);
	process.exitCode = mistakes.length > 0 ? 1 : 0;
}

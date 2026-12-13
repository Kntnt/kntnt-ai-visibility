/** What the global set-up has prepared for a run of the browser tests. */
export interface Run {
	/** The URL of the run's PostgreSQL server, with the templates in it. */
	serverUrl: string;
	/** The path of the built app, to run with Node. */
	app: string;
}

/** The environment variables that hand the run over, since the workers inherit them. */
const variables: Record<keyof Run, string> = {
	serverUrl: 'BROWSER_TESTS_DATABASE_SERVER',
	app: 'BROWSER_TESTS_APP'
};

/** Hands the run over to the workers, which Playwright starts after the global set-up. */
export function handOver({ serverUrl, app }: Run): void {
	process.env[variables.serverUrl] = serverUrl;
	process.env[variables.app] = app;
}

/** The run that the global set-up handed over. */
export function handedOver(): Run {
	const run = { serverUrl: process.env[variables.serverUrl], app: process.env[variables.app] };
	if (!run.serverUrl || !run.app) {
		throw new Error('The global set-up has not prepared a run: run the tests with Playwright.');
	}
	return { serverUrl: run.serverUrl, app: run.app };
}

/** What the global set-up has prepared for a run of the browser tests. */
export interface Run {
	/** The URL of the run's PostgreSQL server, with the templates in it. */
	serverUrl: string;
	/** The path of the built app, to run with Node. */
	app: string;
	/** The address of the playback server, which stands in for the providers' APIs. */
	playback: string;
}

/** The environment variables that hand the run over, since the workers inherit them. */
const variables: Record<keyof Run, string> = {
	serverUrl: 'BROWSER_TESTS_DATABASE_SERVER',
	app: 'BROWSER_TESTS_APP',
	playback: 'BROWSER_TESTS_PLAYBACK'
};

/** Hands the run over to the workers, which Playwright starts after the global set-up. */
export function handOver(run: Run): void {
	for (const [name, variable] of Object.entries(variables)) {
		process.env[variable] = run[name as keyof Run];
	}
}

/** The run that the global set-up handed over. */
export function handedOver(): Run {
	const run = {
		serverUrl: process.env[variables.serverUrl],
		app: process.env[variables.app],
		playback: process.env[variables.playback]
	};
	if (!run.serverUrl || !run.app || !run.playback) {
		throw new Error('The global set-up has not prepared a run: run the tests with Playwright.');
	}
	return { serverUrl: run.serverUrl, app: run.app, playback: run.playback };
}

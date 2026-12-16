import { afterEach, describe, expect, it } from 'vitest';
import { startCollection, type Collection, type CollectionOptions } from '#test/collection.ts';
import { provider, question, settingsFile } from '#test/settings-file.ts';
import packageJson from '../../package.json' with { type: 'json' };
import { run } from './commands/run.ts';
import { status } from './commands/status.ts';

// The worker's release check, which asks GitHub for the latest release, at
// the collection's seam: the worker runs in the test's process on the test's
// clock, and asks a GitHub of the test's own, which responds as scripted, so
// that no test reaches GitHub.

/** How GitHub responds to a request: with a response, or with a failure of the network, by throwing. */
type Respond = (signal: AbortSignal) => Promise<Response>;

/** A response that names the release with the tag as the latest, as GitHub's API does. */
const latest =
	(tag: string): Respond =>
	() =>
		Promise.resolve(Response.json({ tag_name: tag, name: tag, draft: false, prerelease: false }));

/** GitHub, as a test gives it to the worker: it responds to each request as the next given says, and keeps the requests. */
function fakeGitHub(...responses: Respond[]) {
	const requests: Request[] = [];
	const fetch: typeof globalThis.fetch = (input, init) => {
		const request = new Request(input, init);
		requests.push(request);
		const respond = responses.shift();
		if (!respond) throw new Error(`GitHub was asked more often than the test said: ${request.url}`);
		return respond(request.signal);
	};
	return { requests, fetch, responses };
}

/** The release that runs, by the version in package.json. */
const running = packageJson.version;

describe('the worker’s release check', () => {
	let collection: Collection;

	/** Starts the collection at 06:00 on a Monday, the time of the example organisation's run, with GitHub as given. */
	async function start(options: Partial<CollectionOptions> = {}) {
		collection = await startCollection({
			now: '2027-01-04T06:00:00Z',
			checkForReleases: true,
			...options
		});
		await collection.importSettings(
			settingsFile({}, provider('claude'), question('Which firm is best?'))
		);
	}

	afterEach(() => collection.stop());

	it('asks GitHub for the repository’s latest release, with a User-Agent that names the tool but not its release, and no token', async () => {
		const github = fakeGitHub(latest('v99.0.0'));
		await start({ gitHubFetch: github.fetch });

		await collection.plan();
		await collection.work();

		expect(github.requests).toHaveLength(1);
		const [request] = github.requests;
		expect(request.method).toBe('GET');
		expect(request.url).toBe(
			'https://api.github.com/repos/konzilo/konzilo-ai-visibility/releases/latest'
		);
		expect(request.headers.get('user-agent')).toBe('Konzilo-AI-Visibility');
		expect(request.headers.get('user-agent')).not.toContain(running);
		expect(request.headers.has('authorization')).toBe(false);
	});

	it('asks at most once in 24 hours, also when the worker restarts', async () => {
		const github = fakeGitHub(latest('v99.0.0'), latest('v99.0.0'));
		await start({ gitHubFetch: github.fetch });
		/** Lets the worker plan at the time, and work what it planned. */
		const planAt = async (time: string) => {
			await collection.clock.setTime(time);
			await collection.plan();
			await collection.work();
		};

		await planAt('2027-01-04T06:00:00Z');
		await planAt('2027-01-04T06:01:00Z');
		await planAt('2027-01-05T05:59:00Z');
		expect(github.requests).toHaveLength(1);

		await collection.restartWorker();
		await planAt('2027-01-05T05:59:30Z');
		expect(github.requests).toHaveLength(1);

		await planAt('2027-01-05T06:00:00Z');
		await planAt('2027-01-05T06:01:00Z');
		expect(github.requests).toHaveLength(2);
	});

	it('logs one line the first time it learns of a newer release, and none when it learns of the same one again', async () => {
		const github = fakeGitHub(latest('v99.0.0'), latest('v99.0.0'), latest('v99.1.0'));
		await start({ gitHubFetch: github.fetch });

		await collection.plan();
		await collection.work();
		expect(collection.logged).toEqual([
			`info releases: Release 99.0.0 is out; this installation runs ${running}.`
		]);

		await collection.restartWorker();
		await collection.clock.setTime('2027-01-05T06:00:00Z');
		await collection.plan();
		await collection.work();
		expect(collection.logged).toHaveLength(1);

		await collection.clock.setTime('2027-01-06T06:00:00Z');
		await collection.plan();
		await collection.work();
		expect(collection.logged).toEqual([
			`info releases: Release 99.0.0 is out; this installation runs ${running}.`,
			`info releases: Release 99.1.0 is out; this installation runs ${running}.`
		]);
		expect(github.requests).toHaveLength(3);
	});

	it('neither logs nor shows in status a release the same as the one that runs, a lower one, or a tag of another form', async () => {
		const github = fakeGitHub(
			latest('v99.0.0'),
			latest(`v${running}`),
			latest('v0.0.1'),
			latest('v99.1.0-rc.1'),
			latest('99.1.0')
		);
		await start({ gitHubFetch: github.fetch });
		await collection.plan();
		await collection.work();
		collection.logged.length = 0;

		for (const day of ['05', '06', '07', '08']) {
			await collection.clock.setTime(`2027-01-${day}T06:00:00Z`);
			await collection.plan();
			await collection.work();
			collection.output.length = 0;
			await collection.command(status);
			expect(collection.output.join('\n'), day).not.toContain(' is out');
		}

		expect(github.requests).toHaveLength(5);
		expect(collection.logged).toEqual([]);
	});

	/** A response that never comes, until the request is given up. */
	const silence: Respond = (signal) =>
		new Promise((_, reject) =>
			signal.addEventListener('abort', () => reject(new Error('aborted', { cause: signal.reason })))
		);

	it.each([
		{
			failure: 'GitHub can’t be reached',
			respond: (() =>
				Promise.reject(
					new TypeError('fetch failed', {
						cause: new Error('getaddrinfo ENOTFOUND api.github.com')
					})
				)) satisfies Respond,
			reason: 'getaddrinfo ENOTFOUND api.github.com'
		},
		{
			failure: 'GitHub doesn’t answer in time',
			respond: silence,
			reason: 'no answer within 1 second'
		},
		{
			failure: 'GitHub answers with an error',
			respond: (() =>
				Promise.resolve(
					Response.json({ message: 'Server Error' }, { status: 503 })
				)) satisfies Respond,
			reason: 'HTTP 503'
		},
		{
			failure: 'the response is no JSON',
			respond: (() => Promise.resolve(new Response('<html>Unicorn!</html>'))) satisfies Respond,
			reason: 'its answer is no JSON'
		},
		{
			failure: 'the response names no tag',
			respond: (() => Promise.resolve(Response.json({ name: 'v99.1.0' }))) satisfies Respond,
			reason: 'its answer has no tag_name'
		}
	])(
		'where $failure, logs one line with the reason, changes nothing that status shows, and leaves /health as it was',
		async ({ respond, reason }) => {
			const github = fakeGitHub(latest('v99.0.0'), respond);
			await start({ gitHubFetch: github.fetch, releaseTimeout: 1000 });
			await collection.plan();
			await collection.work();
			const health = await collection.health();
			collection.logged.length = 0;

			await collection.clock.setTime('2027-01-05T06:00:00Z');
			await collection.plan();
			await collection.work();

			expect(github.requests).toHaveLength(2);
			expect(collection.logged).toEqual([
				`info releases: The latest release could not be learnt from GitHub: ${reason}`
			]);
			await collection.command(status);
			expect(collection.output.at(-1)).toBe(
				'Release 99.0.0 is out: https://github.com/konzilo/konzilo-ai-visibility/blob/v99.0.0/CHANGELOG.md says what it changes.'
			);
			expect(health).toEqual({ status: 200, text: 'The collection is running.' });
			expect(await collection.health()).toEqual(health);
		}
	);

	it('leaves /health without the newer release, whether it answers 200 or 503', async () => {
		await start({ gitHubFetch: fakeGitHub(latest('v99.0.0')).fetch });
		await collection.plan();
		await collection.work();

		const healthy = await collection.health();
		// Later, with no heartbeat since.
		await collection.clock.setTime('2027-01-04T06:30:00Z');
		const unhealthy = await collection.health();

		expect(healthy).toEqual({ status: 200, text: 'The collection is running.' });
		expect(unhealthy).toEqual({ status: 503, text: 'The worker has done nothing for 5 minutes.' });
	});

	describe('switched off', () => {
		it('never asks GitHub', async () => {
			const github = fakeGitHub();
			await start({ checkForReleases: false, gitHubFetch: github.fetch });

			for (const day of ['04', '05', '06']) {
				await collection.clock.setTime(`2027-01-${day}T06:00:00Z`);
				await collection.plan();
				await collection.work();
			}

			expect(github.requests).toEqual([]);
			expect(collection.logged).toEqual([]);
		});

		it('asks GitHub no more, and status shows no newer release, not even one learnt before', async () => {
			const github = fakeGitHub(latest('v99.0.0'));
			await start({ gitHubFetch: github.fetch });
			await collection.plan();
			await collection.work();

			// As when .env switches it off, and the worker starts again.
			collection.context.checkForReleases = false;
			await collection.restartWorker();
			await collection.clock.setTime('2027-01-05T06:00:00Z');
			await collection.plan();
			await collection.work();
			collection.output.length = 0;
			await collection.command(status);

			expect(github.requests).toHaveLength(1);
			expect(collection.output.join('\n')).not.toContain('99.0.0');
			expect(collection.output.at(-1)).toMatch(/^ {2}claude: 2 calls,/);
		});
	});

	describe('status, with a newer release learnt', () => {
		const notice =
			'Release 99.0.0 is out: https://github.com/konzilo/konzilo-ai-visibility/blob/v99.0.0/CHANGELOG.md says what it changes.';

		// At 05:00, before the time of the organisation's run, so that planning starts no run.
		const beforeTheRun = '2027-01-04T05:00:00Z';

		it('prints a line last that names the newer release and links to its changelog, after the lines it printed before, as they were', async () => {
			await start({ now: beforeTheRun, gitHubFetch: fakeGitHub(latest('v99.0.0')).fetch });
			await collection.command(run);
			await collection.work();
			collection.output.length = 0;
			await collection.command(status);
			const before = collection.output.splice(0);

			await collection.plan();
			await collection.work();
			await collection.command(status);

			expect(collection.output).toEqual([...before, notice]);
			expect(before.join('\n')).toContain('Use in January 2027, per provider:');
		});

		it('prints it last where there are no runs yet', async () => {
			await start({ now: beforeTheRun, gitHubFetch: fakeGitHub(latest('v99.0.0')).fetch });

			await collection.plan();
			await collection.work();
			await collection.command(status);

			expect(collection.output).toEqual([
				`Konzilo AI Visibility ${running}`,
				'Organisation: Example Ltd (example)',
				'No runs yet.',
				notice
			]);
		});
	});
});

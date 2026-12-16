// The worker's release check, which asks GitHub for the latest release, at
// most once in 24 hours, in a job of its own, so that it holds up neither the
// planner nor any other job. It sends GitHub nothing about the installation: no token,
// and a User-Agent that names the tool but not its release.
import { repository } from '#lib/guides.ts';
import { reasonOf } from '#lib/server/db/index.ts';
import { version } from '#lib/server/release.ts';
import { dueToAsk, newerRelease, noteAsking, noteLatestTag } from '#lib/server/releases.ts';
import { count } from '#lib/server/words.ts';
import { releaseQueue } from './queue.ts';
import type { Services } from './services.ts';

/**
 * The address of GitHub's API that gives the repository's latest release,
 * which leaves out drafts and pre-releases. It is built from the
 * repository's address that the links to the guides lead into, so that no
 * other repository is ever asked.
 */
export const latestReleaseAddress = `https://api.github.com/repos${new URL(repository).pathname}/releases/latest`;

/** How long GitHub has to answer, in milliseconds, unless the services give another. */
const defaultTimeout = 10_000;

/**
 * Sends the job that asks GitHub, where the worker checks for releases and
 * is due to ask, as the planner does every minute. A failure is logged, so
 * that the planner's other work is done all the same.
 */
export async function planReleaseCheck(
	services: Pick<Services, 'db' | 'boss' | 'clock' | 'log' | 'checkForReleases'>
): Promise<void> {
	if (!services.checkForReleases) return;
	try {
		if (await dueToAsk(services.db, new Date(services.clock.now()))) {
			await services.boss.send(releaseQueue);
		}
	} catch (error) {
		services.log.error(
			'planner',
			`The question about the latest release could not be planned: ${reasonOf(error)}`
		);
	}
}

/**
 * Asks GitHub for the latest release, as the job of the release queue,
 * where the worker checks for releases and has not asked in 24 hours, and
 * stores its tag, where the response can be read. The first time it learns
 * of a given release newer than the one that runs, it logs it. A failure to
 * reach GitHub, a time-out or a response that can't be read is logged, and
 * changes nothing stored but when it asked. Stopped while it asks, it gives up.
 */
export async function askForLatestRelease(
	services: Pick<
		Services,
		'db' | 'clock' | 'log' | 'checkForReleases' | 'gitHubFetch' | 'releaseTimeout'
	>,
	signal: AbortSignal
): Promise<void> {
	if (!services.checkForReleases) return;
	const asking = await noteAsking(services.db, new Date(services.clock.now()));
	if (!asking) return;
	const check = await askGitHub(services, signal);
	if ('stopped' in check) return;
	if ('failure' in check) {
		services.log.info(
			'releases',
			`The latest release could not be learnt from GitHub: ${check.failure}`
		);
		return;
	}
	await noteLatestTag(services.db, check.tag);
	const newer = newerRelease(check.tag, version);
	if (newer && check.tag !== asking.tagBefore) {
		services.log.info('releases', `Release ${newer} is out; this installation runs ${version}.`);
	}
}

/** What a release check came to: the latest release's tag, why it could not be learnt, or that the worker stopped meanwhile. */
type ReleaseCheck = { tag: string } | { failure: string } | { stopped: true };

/** Asks GitHub for the latest release, within the time limit, and reads its tag from the response. */
async function askGitHub(
	{
		gitHubFetch = fetch,
		releaseTimeout = defaultTimeout
	}: Pick<Services, 'gitHubFetch' | 'releaseTimeout'>,
	signal: AbortSignal
): Promise<ReleaseCheck> {
	const timeout = AbortSignal.timeout(releaseTimeout);
	try {
		const response = await gitHubFetch(latestReleaseAddress, {
			headers: {
				accept: 'application/vnd.github+json',
				'user-agent': 'Kntnt-AI-Visibility',
				'x-github-api-version': '2022-11-28'
			},
			signal: AbortSignal.any([signal, timeout])
		});
		if (!response.ok) {
			await response.body?.cancel();
			return { failure: `HTTP ${response.status}` };
		}
		return tagIn(await response.text());
	} catch (error) {
		if (signal.aborted) return { stopped: true };
		if (timeout.aborted) {
			return { failure: `no answer within ${count(releaseTimeout / 1000, 'second')}` };
		}
		return { failure: reasonOf(error) || 'the request failed' };
	}
}

/** The tag of the release in GitHub's response, or why it can't be read. */
function tagIn(text: string): ReleaseCheck {
	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return { failure: 'its answer is no JSON' };
	}
	const tag: unknown =
		typeof body === 'object' && body !== null && 'tag_name' in body ? body.tag_name : undefined;
	return typeof tag === 'string' ? { tag } : { failure: 'its answer has no tag_name' };
}

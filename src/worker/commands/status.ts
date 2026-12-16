import { timeIn } from '#lib/server/clock.ts';
import { release } from '#lib/server/release.ts';
import { readNewerRelease } from '#lib/server/releases.ts';
import {
	monthIn,
	readAnalysis,
	readCallsStillTried,
	readFailedCalls,
	readRuns,
	readUse
} from '#lib/server/status.ts';
import { agreeing, count } from '#lib/server/words.ts';
import { findOrganisation, readOptions, type Command, type Context } from '../command.ts';

/** How many of the latest runs `status` shows. */
const latestRuns = 10;

/**
 * `status [--organisation <slug>]`: names the release that runs, on its first
 * line, even where it then finds no organisation to show, and shows how the
 * collection of the installation's organisation is going: its latest runs,
 * when and how each started, its status, and how its calls went; the calls
 * that failed in them, and why; those still being tried, where there are any,
 * with their attempts so far; how many of its answers await analysis, and
 * while the analysis keeps failing, its latest error; and the month's calls,
 * tokens and searches per provider, which is what the providers charge for.
 * Status, in the app, shows the same from the same queries. Where a release
 * newer than the one that runs is out, as the worker last learnt from GitHub,
 * it says so on its last line, with the address of the changelog at the new
 * release's tag.
 */
export const status: Command = async (context, args) => {
	const options = readOptions(args, 'status [--organisation <slug>]', {});
	// First, so that the lines after it are as they were before it, for a script that reads them,
	// and before the organisation is found, so that bin/upgrade reads it in any installation.
	context.print(release());
	const organisation = await findOrganisation(context.db, options.organisation);
	await printCollection(context, organisation);
	// Last, so that the lines before it are as they were, for a script that reads them.
	const newer = await readNewerRelease(context.db, context.checkForReleases ?? false);
	if (newer) {
		context.print(`Release ${newer.version} is out: ${newer.changelog} says what it changes.`);
	}
};

/** Prints how the organisation's collection is going. */
async function printCollection(
	{ db, clock, print }: Context,
	organisation: Awaited<ReturnType<typeof findOrganisation>>
): Promise<void> {
	print(`Organisation: ${organisation.name} (${organisation.slug})`);

	const runs = await readRuns(db, organisation.id, { latest: latestRuns });
	if (runs.length === 0) {
		print('No runs yet.');
		return;
	}
	print(`The latest runs, with times in ${organisation.timeZone}:`);
	for (const r of runs) {
		const how = r.trigger === 'hand' ? 'by hand' : 'by the schedule';
		print(
			`  ${timeIn(organisation.timeZone, r.startedAt)}, ${how}, ${r.status}: ` +
				`${r.done} succeeded, ${r.failed} failed, ${r.waiting} still waiting.`
		);
	}

	const failed = await readFailedCalls(
		db,
		runs.map((r) => r.id)
	);
	if (failed.length === 0) {
		print('No calls failed in these runs.');
	} else {
		print('The calls that failed in these runs:');
		for (const f of failed) {
			print(
				`  ${timeIn(organisation.timeZone, f.startedAt)}, ${f.provider}, "${f.question}", ` +
					`failed after ${count(f.attempts, 'attempt')}: ${f.lastError}`
			);
		}
	}

	// Only where there are any, so that the lines are otherwise as they were.
	const stillTried = await readCallsStillTried(
		db,
		runs.map((r) => r.id)
	);
	if (stillTried.length > 0) {
		print('The calls still being tried in these runs:');
		for (const c of stillTried) {
			print(
				`  ${timeIn(organisation.timeZone, c.startedAt)}, ${c.provider}, "${c.question}", ` +
					`${count(c.attempts, 'attempt')} so far, latest error: ${c.lastError}`
			);
		}
	}

	const analysis = await readAnalysis(db, organisation.id);
	if (analysis.awaiting === 0) {
		print('No answers await analysis.');
	} else {
		print(
			`${count(analysis.awaiting, 'answer')} ${agreeing(analysis.awaiting, 'await')} analysis.`
		);
		if (analysis.failure) {
			print(
				`The analysis keeps failing, most recently at ` +
					`${timeIn(organisation.timeZone, analysis.failure.failedAt)}: ${analysis.failure.error}`
			);
		}
	}

	// The month in the organisation's time zone, as the days of its runs are.
	const now = new Date(clock.now());
	const monthName = new Intl.DateTimeFormat('en-GB', {
		timeZone: organisation.timeZone,
		month: 'long',
		year: 'numeric'
	}).format(now);
	const use = await readUse(db, organisation.id, monthIn(organisation.timeZone, now));
	if (use.length === 0) {
		print(`No calls in ${monthName}.`);
		return;
	}
	print(`Use in ${monthName}, per provider:`);
	for (const u of use) {
		print(
			`  ${u.provider}: ${count(u.calls, 'call')}, ${count(u.inputTokens, 'input token')}, ` +
				`${count(u.outputTokens, 'output token')}, ${count(u.searches, 'search', 'searches')}.`
		);
	}
}

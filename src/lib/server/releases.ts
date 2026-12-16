// The latest release, as the worker learns it from GitHub once a day, and
// whether it is newer than the release that runs, which Status and `status`
// tell administrators (ADR 0006). The browser never asks GitHub: the worker
// does, and stores what it learns, where the app reads it.
import { eq, lte } from 'drizzle-orm';
import { changelogAddress } from '../guides.ts';
import type { Executor } from './db/index.ts';
import { latestRelease } from './db/schema.ts';
import { version } from './release.ts';

/** A release newer than the one that runs: its version, such as `0.9.0`, and the address of the changelog at its tag. */
export interface NewerRelease {
	version: string;
	changelog: string;
}

/**
 * The latest release that the worker has learnt, where it is newer than the
 * one that runs, for Status and `status`; none where it is not, or where
 * the installation doesn't check for releases, as `AI_VISIBILITY_CHECK_FOR_RELEASES`
 * says, even where one was learnt before it was switched off.
 */
export async function readNewerRelease(
	db: Executor,
	checking: boolean
): Promise<NewerRelease | undefined> {
	if (!checking) return undefined;
	const [latest] = await db.select({ tag: latestRelease.tag }).from(latestRelease);
	const newer = latest?.tag ? newerRelease(latest.tag, version) : undefined;
	return newer ? { version: newer, changelog: changelogAddress(newer) } : undefined;
}

/** How long the worker waits after asking GitHub before it asks again: 24 hours, also across its restarts. */
const askEvery = 24 * 60 * 60_000;

/** Whether the worker is due to ask GitHub at this time: it never has, or last did 24 hours ago or more. */
export async function dueToAsk(db: Executor, now: Date): Promise<boolean> {
	const [asked] = await db.select({ at: latestRelease.askedAt }).from(latestRelease);
	return !asked || asked.at.getTime() <= now.getTime() - askEvery;
}

/**
 * Notes that the worker asks GitHub at this time, where it is due to, and
 * gives the tag it learnt before, if any; or nothing where it is not due,
 * so that however many jobs ask at once, GitHub is asked once.
 */
export async function noteAsking(
	db: Executor,
	now: Date
): Promise<{ tagBefore: string | null } | undefined> {
	const [noted] = await db
		.insert(latestRelease)
		.values({ askedAt: now })
		.onConflictDoUpdate({
			target: latestRelease.id,
			set: { askedAt: now },
			setWhere: lte(latestRelease.askedAt, new Date(now.getTime() - askEvery))
		})
		.returning({ tagBefore: latestRelease.tag });
	return noted;
}

/** Stores the latest release's tag, as GitHub's answer gave it, in place of the one learnt before. */
export async function noteLatestTag(db: Executor, tag: string): Promise<void> {
	await db.update(latestRelease).set({ tag }).where(eq(latestRelease.id, true));
}

/** A release's version, as three numbers with no leading zeros, such as `0.10.0`. */
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

/** The three numbers of a version, or none where it has another form. */
function numbersOf(version: string): bigint[] | undefined {
	return versionPattern.exec(version)?.slice(1).map(BigInt);
}

/**
 * Whether a version, such as `0.10.0`, is higher than another, such as
 * `0.9.0`, compared number by number; never where either is not three
 * numbers with no leading zeros.
 */
export function isHigher(version: string, than: string): boolean {
	const numbers = numbersOf(version);
	const others = numbersOf(than);
	if (!numbers || !others) return false;
	for (const [i, number] of numbers.entries()) {
		if (number !== others[i]) return number > others[i];
	}
	return false;
}

/**
 * The version of the release that the tag names, such as `0.9.0` for
 * `v0.9.0`, where it is higher than the version that runs, compared number
 * by number, so that 0.10.0 is higher than 0.9.0; none where the tag names
 * the release that runs or a lower one, or is not `v` and three numbers.
 */
export function newerRelease(tag: string, running: string): string | undefined {
	const named = tag.startsWith('v') ? tag.slice(1) : undefined;
	return named !== undefined && isHigher(named, running) ? named : undefined;
}

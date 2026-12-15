// When a delivery that failed is tried again. A delivery fails when its
// receiver answers with a status that isn't 2xx, a redirect among them, or
// doesn't answer within 30 seconds, or the network fails, or the secret can't
// be read, or the address no longer passes the check. The same delivery is
// then tried again, with the same id, after pauses that grow, for as long as
// it fails, and the destination sends nothing else meanwhile, so that no day
// is skipped.

/** The pause after a delivery's first attempt, when it failed, in milliseconds. */
const firstPause = 60_000;

/** The longest pause between a delivery's attempts, in milliseconds, so that a receiver mended is never kept waiting long. */
const longestPause = 60 * 60_000;

/**
 * How long a delivery that failed waits before it is tried again, in
 * milliseconds, after its attempts so far, each of which failed: a minute
 * after the first, and twice as long after each one after it, so 1, 2, 4…
 * minutes, but never more than an hour.
 */
export function pauseAfter(attempts: number): number {
	return Math.min(firstPause * 2 ** Math.max(attempts - 1, 0), longestPause);
}

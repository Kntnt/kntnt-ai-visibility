/** Tells the time. The worker and the commands take it from here, so that tests can set it. */
export interface Clock {
	/** Milliseconds since the epoch, as `Date.now()`. */
	now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

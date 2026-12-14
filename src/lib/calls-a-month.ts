// How many calls a month the settings make: the one place that works it out,
// for the Schedule section, the review of a change to the settings and the
// import alike.

/** What the calls a month are worked out from. */
export interface CallsAMonthParts {
	activeQuestions: number;
	providersSwitchedOn: number;
	/** None while there is no schedule. */
	timesAWeek: number;
}

/**
 * The calls a month: every active question put to every provider switched on,
 * the times a week, over a month of 52 ÷ 12 weeks, rounded.
 */
export function callsAMonth({
	activeQuestions,
	providersSwitchedOn,
	timesAWeek
}: CallsAMonthParts): number {
	return Math.round((activeQuestions * providersSwitchedOn * timesAWeek * 52) / 12);
}

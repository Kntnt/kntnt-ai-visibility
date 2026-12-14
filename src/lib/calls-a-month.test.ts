import { expect, test } from 'vitest';
import { callsAMonth } from './calls-a-month.ts';

// Calls a month = active questions × providers switched on × times a week × 52 ÷ 12, rounded.
test.for([
	{ activeQuestions: 24, providersSwitchedOn: 3, timesAWeek: 4, calls: 1248 },
	{ activeQuestions: 28, providersSwitchedOn: 3, timesAWeek: 4, calls: 1456 },
	{ activeQuestions: 1, providersSwitchedOn: 1, timesAWeek: 7, calls: 30 },
	{ activeQuestions: 1, providersSwitchedOn: 1, timesAWeek: 1, calls: 4 },
	{ activeQuestions: 1, providersSwitchedOn: 1, timesAWeek: 2, calls: 9 },
	{ activeQuestions: 3, providersSwitchedOn: 1, timesAWeek: 1, calls: 13 },
	{ activeQuestions: 0, providersSwitchedOn: 3, timesAWeek: 7, calls: 0 },
	{ activeQuestions: 5, providersSwitchedOn: 0, timesAWeek: 7, calls: 0 },
	{ activeQuestions: 5, providersSwitchedOn: 2, timesAWeek: 0, calls: 0 }
])(
	'$activeQuestions questions × $providersSwitchedOn providers × $timesAWeek times a week give $calls calls a month',
	({ calls, ...settings }) => {
		expect(callsAMonth(settings)).toBe(calls);
	}
);

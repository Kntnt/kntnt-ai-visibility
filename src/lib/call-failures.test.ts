import { describe, expect, test } from 'vitest';
import { failureInWords, type ToolFailure } from './call-failures.ts';

// The words of every failure of a call that is the tool's own, in English, as
// the worker stores it and the commands print it, and in Swedish. The table is
// typed so that a failure without words here fails the type check.

const cases: {
	[F in ToolFailure['failure']]: {
		failure: Extract<ToolFailure, { failure: F }>;
		en: string;
		sv: string;
	};
} = {
	'no-key': {
		failure: { failure: 'no-key', variable: 'AI_VISIBILITY_CLAUDE_API_KEY' },
		en: 'No API key is set: enter one in Settings, or set the environment variable AI_VISIBILITY_CLAUDE_API_KEY.',
		sv: 'Ingen API-nyckel är satt: ange en i Inställningar, eller sätt miljövariabeln AI_VISIBILITY_CLAUDE_API_KEY.'
	},
	'unreadable-key': {
		failure: { failure: 'unreadable-key' },
		en: 'The API key saved in Settings can’t be read, since the key secret has changed or is missing. Enter the key again in Settings.',
		sv: 'API-nyckeln som sparats i Inställningar kan inte läsas, eftersom nyckelhemligheten har ändrats eller saknas. Ange nyckeln igen i Inställningar.'
	},
	unfinished: {
		failure: { failure: 'unfinished', provider: 'Claude', continuations: 5 },
		en: 'Claude had not finished the answer after 5 continuations of its paused turn.',
		sv: 'Claude hade inte gjort klart svaret efter 5 fortsättningar av sin pausade tur.'
	},
	'no-answer': {
		failure: { failure: 'no-answer' },
		en: 'No answer came within two minutes.',
		sv: 'Inget svar kom inom två minuter.'
	}
};

describe('a failure of the tool’s own in words', () => {
	test.for(Object.values(cases))('$failure.failure: $en', ({ failure, en, sv }) => {
		expect(failureInWords(failure, 'en')).toBe(en);
		expect(failureInWords(failure, 'sv')).toBe(sv);
	});
});

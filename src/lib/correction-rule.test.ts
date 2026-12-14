import { describe, expect, test } from 'vitest';
import { correctionVerdict } from './correction-rule.ts';

// The rule that guards the choice between a correction and a new question,
// when a question's text changes (ADR 0004): the three verdicts, at the edges
// of the words that may differ, the letters each may differ by, and the
// length of a word that may differ by two.

describe('only case and punctuation differ', () => {
	test.for([
		['the same text', 'Which firm is best?', 'Which firm is best?'],
		['capitals', 'which firm in leeds is best?', 'Which firm in Leeds is best?'],
		['punctuation', 'Which firm is best', 'Which firm is best?'],
		['punctuation inside a word', 'Whos the best payroll firm?', 'Who’s the best payroll firm?'],
		['a hyphen', 'Is an e-mail newsletter worth it?', 'Is an email newsletter worth it?'],
		['runs of white space', 'Which firm  is\tbest?', 'Which firm is best?'],
		['white space at the ends', ' Which firm is best? ', 'Which firm is best?'],
		['capitals outside English', 'VILKEN BYRÅ ÄR BÄST I MALMÖ?', 'Vilken byrå är bäst i Malmö?'],
		['a letter composed, or not', 'Which café is best?', 'Which cafe\u0301 is best?']
	])('in %s', ([, before, after]) => {
		expect(correctionVerdict(before, after)).toBe('case-and-punctuation');
	});
});

describe('within the rule', () => {
	test.for([
		[
			'one letter added',
			'Which firm is best for a smal business?',
			'Which firm is best for a small business?'
		],
		[
			'one letter removed',
			'Which firm is best for a smalll business?',
			'Which firm is best for a small business?'
		],
		['one letter replaced', 'Which firm is bust?', 'Which firm is best?'],
		['two letters swapped', 'Which firm is bset?', 'Which firm is best?'],
		['a word of one letter replaced', 'Which firm suits a café?', 'Which firm suits i café?'],
		['two words, each by one letter', 'Whcih firm is bset?', 'Which firm is best?'],
		[
			'a word of eight letters, by two',
			'Who is best for a small bisuness?',
			'Who is best for a small business?'
		],
		[
			'a word of eight letters once corrected, by two',
			'Who is best for a small busnes?',
			'Who is best for a small business?'
		],
		[
			'a word of eight letters before it is corrected, by two',
			'Who is best for a small business?',
			'Who is best for a small busnes?'
		],
		[
			'two words of eight letters or more, by two each',
			'Which acountnt for my busnes?',
			'Which accountant for my business?'
		],
		[
			'a word of eight letters or more by two, and another by one',
			'Which acountnt for my busness?',
			'Which accountant for my business?'
		],
		['capitals and punctuation besides', 'which firm is bset', 'Which firm is best?']
	])('with %s', ([, before, after]) => {
		expect(correctionVerdict(before, after)).toBe('within');
	});
});

describe('outside the rule', () => {
	test.for([
		['a word added', 'Which firm is best?', 'Which firm is the best?'],
		['a word removed', 'Which firm is the best?', 'Which firm is best?'],
		['two words swapped', 'Which firm is best?', 'Which is firm best?'],
		['three words, each by one letter', 'Whcih frim is bset?', 'Which firm is best?'],
		[
			'a word of seven letters once corrected, by two',
			'Who keeps the acont?',
			'Who keeps the account?'
		],
		['a word of seven letters, by two', 'Who runs payroll in York?', 'Who runs pyarlol in York?'],
		[
			'a word of eight letters or more, by three',
			'Which acontnt is best?',
			'Which accountant is best?'
		],
		['a word replaced', 'Which firm is best?', 'Which firm is worst?'],
		['two words joined', 'Who runs pay roll in York?', 'Who runs payroll in York?'],
		['the text emptied', 'Which firm is best?', '']
	])('with %s', ([, before, after]) => {
		expect(correctionVerdict(before, after)).toBe('outside');
	});
});

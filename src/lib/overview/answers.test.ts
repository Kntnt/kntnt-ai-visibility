import { describe, expect, test } from 'vitest';
import { answersAction, answersForm, readAnswersForm, type FigureAsked } from './answers.ts';

// The form in which the side sheet asks the Overview's action for a page of
// the answers behind a figure, and the action's address.

const brand = '0b9d2f4e-3c1a-4e8b-9f7d-2a6c5e1b8d40';
const question = '5e7a1c3b-9d2f-4b6e-8a0c-1f3d5b7e9a2c';

/** A form of the given fields. */
function formOf(fields: Record<string, string>): FormData {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	return form;
}

describe('a form of answersForm', () => {
	test.for<FigureAsked>([
		{ figure: 'basis' },
		{ figure: { metric: 'exposure', trackedBrandId: brand } },
		{ figure: { metric: 'mention', trackedBrandId: brand }, row: { question } },
		{ figure: { metric: 'citation', trackedBrandId: brand }, row: { provider: 'claude' } },
		{ figure: 'basis', row: { grouping: 'Area', group: 'Payroll' } },
		{
			figure: { metric: 'exposure', trackedBrandId: brand },
			row: { grouping: 'Area', group: null }
		}
	])('reads back as the figure and row it asks for: %j', (asked) => {
		expect(readAnswersForm(answersForm(asked, 3))).toEqual({ row: undefined, ...asked, page: 3 });
	});
});

describe('a form that is not one of answersForm', () => {
	test.for<[string, Record<string, string>]>([
		['without a page', { figure: 'basis' }],
		['with page 0', { figure: 'basis', page: '0' }],
		['with a page that is no number', { figure: 'basis', page: '2a' }],
		['without a figure', { page: '1' }],
		['with a metric that is none', { figure: 'share', brand, page: '1' }],
		['with a metric and no brand', { figure: 'exposure', page: '1' }],
		['with a brand that is no id', { figure: 'exposure', brand: 'Example Ltd', page: '1' }],
		['with a question that is no id', { figure: 'basis', question: 'Who?', page: '1' }],
		['with two rows', { figure: 'basis', question, provider: 'claude', page: '1' }],
		['with a group and no grouping', { figure: 'basis', group: 'Payroll', page: '1' }]
	])('is refused: %s', ([, fields]) => {
		expect(readAnswersForm(formOf(fields))).toBeUndefined();
	});
});

describe('the action', () => {
	test('is the Overview’s action answers, with the query string of its period and filters', () => {
		expect(answersAction('')).toBe('/?/answers');
		expect(answersAction('?from=2026-01-01&to=2026-03-31')).toBe(
			'/?from=2026-01-01&to=2026-03-31&/answers'
		);
	});
});

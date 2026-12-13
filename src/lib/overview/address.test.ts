import { describe, expect, test } from 'vitest';
import { overviewQuery, readOverviewAddress } from './address.ts';

// The Overview's address: what its query string chooses, on a given day, in
// an installation whose first day with a counted answer is given.

/** Reads the query on 13 December 2026, with answers from 1 July 2024 on. */
const read = (
	query: string,
	today = '2026-12-13',
	firstDayWithAnswers: string | null = '2024-07-01'
) => readOverviewAddress(new URLSearchParams(query), { today, firstDayWithAnswers });

describe('the period', () => {
	test('is by default the last 90 days, up to yesterday', () => {
		expect(read('')).toEqual({
			preset: '90',
			period: { first: '2026-09-14', last: '2026-12-12' },
			comparison: undefined
		});
	});

	test.for([
		['28', '2026-11-15', '2026-12-12'],
		['tq', '2026-10-01', '2026-12-12'],
		['lq', '2026-07-01', '2026-09-30'],
		['ytd', '2026-01-01', '2026-12-12'],
		['12m', '2025-12-13', '2026-12-12']
	])('p=%s gives %s to %s', ([preset, first, last]) => {
		expect(read(`p=${preset}`)).toMatchObject({ preset, period: { first, last } });
	});

	test.for([
		['tq', '2026-12-31', '2026-12-31'],
		['lq', '2026-10-01', '2026-12-31'],
		['ytd', '2026-12-31', '2026-12-31'],
		['12m', '2026-01-01', '2026-12-31'],
		['28', '2026-12-04', '2026-12-31']
	])(
		'on the first day of a year, p=%s gives %s to %s, since no day of the new year has passed',
		([preset, first, last]) => {
			expect(read(`p=${preset}`, '2027-01-01')).toMatchObject({ period: { first, last } });
		}
	);

	test('the last 12 months up to 29 February begin on 1 March a year earlier', () => {
		expect(read('p=12m', '2028-03-01').period).toEqual({ first: '2027-03-01', last: '2028-02-29' });
	});

	test('is the days given by from and to, which make it a custom period', () => {
		expect(read('from=2025-01-06&to=2025-06-30')).toEqual({
			preset: null,
			period: { first: '2025-01-06', last: '2025-06-30' },
			comparison: undefined
		});
	});

	test('takes a day given alone in place of that end of the default period, or of the preset given', () => {
		expect(read('from=2026-11-01')).toMatchObject({
			preset: null,
			period: { first: '2026-11-01', last: '2026-12-12' }
		});
		expect(read('to=2026-11-30')).toMatchObject({
			preset: null,
			period: { first: '2026-09-14', last: '2026-11-30' }
		});
		expect(read('p=lq&to=2026-08-31')).toMatchObject({
			preset: null,
			period: { first: '2026-07-01', last: '2026-08-31' }
		});
	});

	test.for([
		'p=90',
		'p=7',
		'p=',
		'from=2026-13-01',
		'to=2026-02-30',
		'from=1%20Jan%202026',
		'to=2026-1-5'
	])('falls back to the default for the invalid %s', (query) => {
		expect(read(query)).toMatchObject({
			preset: '90',
			period: { first: '2026-09-14', last: '2026-12-12' }
		});
	});

	test('moves a day before the first day with answers, or after yesterday, inside that range', () => {
		expect(read('from=2020-01-01&to=2024-09-30').period).toEqual({
			first: '2024-07-01',
			last: '2024-09-30'
		});
		expect(read('from=2026-11-01&to=2027-06-30').period).toEqual({
			first: '2026-11-01',
			last: '2026-12-12'
		});
		expect(read('from=2030-01-01&to=2031-01-01').period).toEqual({
			first: '2026-12-12',
			last: '2026-12-12'
		});
		expect(read('p=12m', '2024-10-01').period).toEqual({ first: '2024-07-01', last: '2024-09-30' });
	});

	test('swaps a reversed range', () => {
		expect(read('from=2025-06-30&to=2025-01-06').period).toEqual({
			first: '2025-01-06',
			last: '2025-06-30'
		});
		expect(read('from=2026-12-01&to=2020-01-01').period).toEqual({
			first: '2024-07-01',
			last: '2026-12-01'
		});
	});

	test('is the preset whose days from and to give', () => {
		expect(read('from=2026-11-15&to=2026-12-12')).toEqual({
			preset: '28',
			period: { first: '2026-11-15', last: '2026-12-12' },
			comparison: undefined
		});
		expect(read('from=2026-07-01&to=2026-09-30')).toMatchObject({ preset: 'lq' });
		expect(read('p=12m&from=2026-01-01')).toMatchObject({ preset: 'ytd' });
		expect(read('from=2026-09-14&to=2026-12-12')).toMatchObject({ preset: '90' });
	});

	test('is the preset whose days, moved inside the days with answers, from and to give', () => {
		expect(read('from=2020-01-01&to=2024-09-30', '2024-10-01')).toMatchObject({
			preset: 'lq',
			period: { first: '2024-07-01', last: '2024-09-30' }
		});
	});

	test('reaches back without a limit in an installation with no counted answer', () => {
		expect(read('from=2020-01-01&to=2020-03-31', '2026-12-13', null).period).toEqual({
			first: '2020-01-01',
			last: '2020-03-31'
		});
	});
});

describe('the comparison', () => {
	test.for([
		['year', 'year'],
		['prev', 'previous'],
		['none', 'none']
	])('cmp=%s chooses %s', ([key, comparison]) => {
		expect(read(`cmp=${key}`).comparison).toBe(comparison);
	});

	test.for(['previous', 'YEAR', 'fallback', ''])(
		'is left to the fallback for the invalid cmp=%s',
		(value) => {
			expect(read(`cmp=${value}`).comparison).toBeUndefined();
		}
	);
});

describe('the address written', () => {
	test.for([
		['', ''],
		['p=90&cmp=fallback', ''],
		['p=28', '?p=28'],
		['p=lq&cmp=prev', '?p=lq&cmp=prev'],
		['cmp=none&p=ytd', '?p=ytd&cmp=none'],
		['to=2025-06-30&from=2025-01-06&cmp=year', '?from=2025-01-06&to=2025-06-30&cmp=year'],
		['from=2025-06-30&to=2020-01-01', '?from=2024-07-01&to=2025-06-30'],
		['p=12m&from=2026-01-01', '?p=ytd'],
		['from=2026-09-14&to=2026-12-12&cmp=prev', '?cmp=prev'],
		['p=7&from=x&cmp=y&other=z', '']
	])('for %s is "%s", leaving out each key at its default', ([query, written]) => {
		expect(overviewQuery(read(query))).toBe(written);
	});
});

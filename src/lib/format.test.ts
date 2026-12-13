import { describe, expect, test } from 'vitest';
import {
	formatDate,
	formatDateRange,
	formatDateTime,
	formatNumber,
	formatPercentage
} from './format.ts';

// Intl writes a no-break space (\u00a0) and a thin space (\u2009) where a
// language wants a space that never breaks a line.

describe('a number', () => {
	test.for([
		['en', 31204, '31,204'],
		['sv', 31204, '31\u00a0204'],
		['en', 12.5, '12.5'],
		['sv', 12.5, '12,5']
	] as const)('in %s, %d is written %s', ([language, value, text]) => {
		expect(formatNumber(value, language)).toBe(text);
	});
});

describe('a percentage', () => {
	test.for([
		['en', 0.123, '12.3%'],
		['sv', 0.123, '12,3\u00a0%'],
		['en', 0.5, '50.0%'],
		['sv', 1, '100,0\u00a0%'],
		['en', 0.12345, '12.3%'],
		['sv', 0.12351, '12,4\u00a0%']
	] as const)('in %s, the share %d is written %s, with one decimal', ([language, share, text]) => {
		expect(formatPercentage(share, language)).toBe(text);
	});
});

describe('a date', () => {
	test.for([
		['en', '2026-12-12', '12 Dec 2026'],
		['sv', '2026-12-12', '12 dec. 2026'],
		['en', '2026-01-01', '1 Jan 2026'],
		['sv', '2026-01-01', '1 jan. 2026']
	] as const)('in %s, %s is written %s', ([language, day, text]) => {
		expect(formatDate(day, language)).toBe(text);
	});
});

describe('a range of dates', () => {
	test.for([
		['en', '2026-09-01', '2026-12-12', '1 Sept\u2009–\u200912 Dec 2026'],
		['sv', '2026-09-01', '2026-12-12', '1 sep.–12 dec. 2026'],
		['en', '2026-12-01', '2026-12-12', '1\u2009–\u200912 Dec 2026'],
		['sv', '2026-12-01', '2026-12-12', '1–12 dec. 2026'],
		['en', '2025-12-01', '2026-01-12', '1 Dec 2025\u2009–\u200912 Jan 2026'],
		['sv', '2025-12-01', '2026-01-12', '1 dec. 2025–12 jan. 2026'],
		['en', '2026-12-12', '2026-12-12', '12 Dec 2026'],
		['sv', '2026-12-12', '2026-12-12', '12 dec. 2026']
	] as const)('in %s, %s to %s is written %s', ([language, first, last, text]) => {
		expect(formatDateRange(first, last, language)).toBe(text);
	});
});

describe('a time', () => {
	test.for([
		['en', 'Europe/Stockholm', '2099-01-01T12:00:00Z', '1 Jan 2099, 13:00'],
		['sv', 'Europe/Stockholm', '2099-01-01T12:00:00Z', '1 jan. 2099 13:00'],
		['en', 'America/New_York', '2099-01-01T12:00:00Z', '1 Jan 2099, 07:00'],
		['en', 'Asia/Tokyo', '2026-12-31T15:30:00Z', '1 Jan 2027, 00:30']
	] as const)('in %s and %s, %s is written %s', ([language, timeZone, instant, text]) => {
		expect(formatDateTime(new Date(instant), timeZone, language)).toBe(text);
	});
});

test.for(['America/Los_Angeles', 'Pacific/Kiritimati'])(
	'a date is the day given, also on a machine in %s',
	(timeZone) => {
		const before = process.env.TZ;
		process.env.TZ = timeZone;
		try {
			expect(formatDate('2026-12-31', 'en')).toBe('31 Dec 2026');
			expect(formatDateRange('2026-01-01', '2026-12-31', 'en')).toBe(
				'1 Jan\u2009–\u200931 Dec 2026'
			);
		} finally {
			if (before === undefined) delete process.env.TZ;
			else process.env.TZ = before;
		}
	}
);

test('without a language, the text is in the language of the interface, at first British English', () => {
	expect(formatPercentage(0.123)).toBe('12.3%');
	expect(formatDate('2026-12-12')).toBe('12 Dec 2026');
});

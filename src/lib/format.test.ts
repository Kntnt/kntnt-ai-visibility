import { describe, expect, test } from 'vitest';
import {
	formatAlternatives,
	formatChange,
	formatDate,
	formatDateRange,
	formatDateTime,
	formatDuration,
	formatList,
	formatMargin,
	formatMonth,
	formatNumber,
	formatPercentage,
	formatPoints,
	formatTime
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

describe('a list', () => {
	test.for([
		['en', ['a'], 'a'],
		['sv', ['a'], 'a'],
		['en', ['a', 'b'], 'a and b'],
		['sv', ['a', 'b'], 'a och b'],
		['en', ['a', 'b', 'c'], 'a, b and c'],
		['sv', ['a', 'b', 'c'], 'a, b och c']
	] as const)('in %s, %j is written %s', ([language, items, text]) => {
		expect(formatList([...items], language)).toBe(text);
	});
});

describe('alternatives', () => {
	test.for([
		['en', ['a'], 'a'],
		['en', ['a', 'b'], 'a or b'],
		['sv', ['a', 'b'], 'a eller b'],
		['en', ['a', 'b', 'c'], 'a, b or c'],
		['sv', ['a', 'b', 'c'], 'a, b eller c']
	] as const)('in %s, %j is written %s', ([language, items, text]) => {
		expect(formatAlternatives([...items], language)).toBe(text);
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

describe('a time of day', () => {
	test.for([
		['en', 'Europe/London', '2026-12-14T10:14:59Z', '10:14'],
		['sv', 'Europe/Stockholm', '2026-12-14T10:14:00Z', '11:14'],
		['en', 'America/New_York', '2027-01-01T03:05:00Z', '22:05']
	] as const)('in %s and %s, %s is written %s', ([language, timeZone, instant, text]) => {
		expect(formatTime(new Date(instant), timeZone, language)).toBe(text);
	});
});

describe('how long something took', () => {
	test.for([
		['en', 0.3, '1 ms'],
		['en', 84.4, '84 ms'],
		['sv', 84.4, '84 ms'],
		['en', 999.4, '999 ms'],
		['en', 999.6, '1.0 seconds'],
		['en', 1520, '1.5 seconds'],
		['sv', 1520, '1,5 sekunder'],
		['en', 30_012, '30.0 seconds']
	] as const)('in %s, %d milliseconds is written %s', ([language, took, text]) => {
		expect(formatDuration(took, language)).toBe(text);
	});
});

describe('a month', () => {
	test.for([
		['en', '2026-12', 'December 2026'],
		['sv', '2026-12', 'december 2026'],
		['en', '2027-01', 'January 2027'],
		['sv', '2027-01', 'januari 2027']
	] as const)('in %s, %s is written %s', ([language, month, text]) => {
		expect(formatMonth(month, language)).toBe(text);
	});
});

describe('a margin of error', () => {
	test.for([
		['en', { low: 0.349, high: 0.509 }, '8.0'],
		['sv', { low: 0.349, high: 0.509 }, '8,0'],
		['en', { low: 0, high: 0.0123 }, '0.6'],
		['en', { low: 0, high: 1 }, '50.0']
	] as const)(
		'in %s, half the width of the interval %o is written %s, in percentage points with one decimal',
		([language, interval, text]) => {
			expect(formatMargin(interval, language)).toBe(text);
		}
	);
});

describe('a number of percentage points', () => {
	test.for([
		['en', 1.234, '+1.2'],
		['en', -0.84, '\u22120.8'],
		['en', 0.04, '0.0'],
		['en', -0.04, '0.0'],
		['en', 12.345, '+12.3'],
		['sv', 1.234, '+1,2'],
		['sv', -12.34, '\u221212,3'],
		['sv', -0.049, '0,0']
	] as const)(
		'in %s, %d is written %s, with one decimal and a true minus, and no sign where it rounds to zero',
		([language, points, text]) => {
			expect(formatPoints(points, language)).toBe(text);
		}
	);
});

describe('a change', () => {
	test.for([
		['en', 1.234, '\u25b2 +1.2 pp'],
		['en', -0.84, '\u25bc \u22120.8 pp'],
		['en', 0.04, '\u2192 0.0 pp'],
		['en', -0.04, '\u2192 0.0 pp'],
		['en', 0.06, '\u25b2 +0.1 pp'],
		['sv', 1.234, '\u25b2 +1,2 %-enh.'],
		['sv', -0.84, '\u25bc \u22120,8 %-enh.'],
		['sv', 0.01, '\u2192 0,0 %-enh.']
	] as const)(
		'in %s, %d percentage points are written %s: an arrow up, down or, where it rounds to zero, across',
		([language, points, text]) => {
			expect(formatChange(points, language)).toBe(text);
		}
	);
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

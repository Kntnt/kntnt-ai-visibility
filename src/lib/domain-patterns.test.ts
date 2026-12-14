import { describe, expect, test } from 'vitest';
import { analyse } from './analysis/index.ts';
import { choiceFor, patternFor, testWebAddress, type SimpleChoice } from './domain-patterns.ts';

// The simple mode of a domain's pattern, both ways: each of its three choices
// makes a pattern that counts what the choice says and nothing more, as the
// analysis counts it, and reading that pattern back gives the same choice.

/** Whether the analysis counts a source reference to the address as a citation of a domain with the pattern. */
function analysisCounts(address: string, pattern: string): boolean {
	const { citations } = analyse(
		{ text: '', sourceReferences: [{ title: null, url: address }] },
		{
			trackedBrands: [{ id: 'brand', nameVariants: [], domains: [{ id: 'domain', pattern }] }],
			endings: []
		}
	);
	return citations.length > 0;
}

describe.for<{ choice: SimpleChoice; counts: string[]; countsNot: string[] }>([
	{
		choice: { choice: 'subdomains' },
		counts: [
			'https://example.com',
			'http://example.com',
			'https://example.com/',
			'https://www.example.com/page',
			'https://shop.example.com/offer',
			'https://a.b.example.com/offer?x=1',
			'https://example.com:8080/page',
			'https://example.com?page=2',
			'https://example.com#top',
			'HTTPS://Shop.Example.COM/Offer'
		],
		countsNot: [
			'https://example.co',
			'https://notexample.com',
			'https://example.com.other.net/page',
			'https://example.community',
			'https://other.net/?to=https://example.com',
			'ftp://example.com/file'
		]
	},
	{
		choice: { choice: 'domain-only' },
		counts: [
			'https://example.com',
			'http://example.com/',
			'https://www.example.com/page',
			'https://example.com:8080/page',
			'https://www.example.com?page=2',
			'https://example.com#top',
			'HTTPS://WWW.Example.COM/Offer'
		],
		countsNot: [
			'https://shop.example.com/offer',
			'https://www.shop.example.com/offer',
			'https://wwwexample.com',
			'https://www.example.co',
			'https://example.com.other.net/page',
			'https://notexample.com'
		]
	},
	{
		choice: { choice: 'path', path: '/accounting' },
		counts: [
			'https://example.com/accounting',
			'http://www.example.com/accounting/tax',
			'https://example.com/accounting?page=2',
			'https://example.com:8080/accounting#top'
		],
		countsNot: [
			'https://example.com',
			'https://example.com/',
			'https://example.com/accountingfirm',
			'https://example.com/other/accounting',
			'https://shop.example.com/accounting',
			'https://example.com.other.net/accounting'
		]
	},
	{
		choice: { choice: 'path', path: '/accounting/' },
		counts: ['https://example.com/accounting/', 'https://www.example.com/accounting/tax'],
		countsNot: ['https://example.com/accounting', 'https://example.com/accounting-firm/']
	},
	{
		choice: { choice: 'path', path: '/news/a.b+(c)' },
		counts: ['https://example.com/news/a.b+(c)', 'https://example.com/news/a.b+(c)/more'],
		countsNot: ['https://example.com/news/aXb+(c)', 'https://example.com/news/a.bb(c)']
	}
])('$choice.choice', ({ choice, counts, countsNot }) => {
	const pattern = patternFor('example.com', choice);

	test.for(counts)('counts %s', (address) => {
		expect(analysisCounts(address, pattern)).toBe(true);
	});

	test.for(countsNot)('does not count %s', (address) => {
		expect(analysisCounts(address, pattern)).toBe(false);
	});

	test('reads back as the same choice', () => {
		expect(choiceFor('example.com', pattern)).toEqual(choice);
	});
});

test.for([
	// Written under Advanced, or in the settings file.
	'^https?://(www\\.)?example\\.com/accounting/',
	'^https?://example\\.com/',
	'^https?://([a-z0-9-]+\\.)*example\\.com',
	'^https?://([a-z0-9-]+\\.)*example\\.com(:[0-9]+)?([/?#]|$)|^https?://example\\.net/',
	'^https?://(www\\.)?Example\\.com(:[0-9]+)?([/?#]|$)',
	'example\\.com',
	'',
	// A choice's pattern for another domain.
	'^https?://([a-z0-9-]+\\.)*example\\.org(:[0-9]+)?([/?#]|$)',
	'^https?://(www\\.)?example\\.com\\.au(:[0-9]+)?([/?#]|$)',
	// Paths that the simple mode would write otherwise.
	'^https?://(www\\.)?example\\.com(:[0-9]+)?/a.b([/?#]|$)',
	'^https?://(www\\.)?example\\.com(:[0-9]+)?accounting([/?#]|$)',
	'^https?://(www\\.)?example\\.com(:[0-9]+)?/accounting/([/?#]|$)',
	'^https?://(www\\.)?example\\.com(:[0-9]+)?/accounting(/|$)'
])('the pattern %s of example.com is a custom pattern', (pattern) => {
	expect(choiceFor('example.com', pattern)).toEqual({ choice: 'custom' });
});

test.for([
	{ typed: 'accounting', path: '/accounting' },
	{ typed: ' /accounting/ ', path: '/accounting/' },
	{ typed: '', path: '/' }
])('a path typed as "$typed" is $path', ({ typed, path }) => {
	const pattern = patternFor('example.com', { choice: 'path', path: typed });
	expect(choiceFor('example.com', pattern)).toEqual({ choice: 'path', path });
});

// The test box: whether a web address counts as a citation of a domain with
// the pattern, which must be what the analysis finds in an answer that
// writes the address.
describe.for([
	{
		pattern: patternFor('example.com', { choice: 'subdomains' }),
		typed: 'https://shop.example.com/offer',
		address: 'https://shop.example.com/offer',
		counts: true
	},
	{
		pattern: patternFor('example.com', { choice: 'domain-only' }),
		typed: 'https://shop.example.com/offer',
		address: 'https://shop.example.com/offer',
		counts: false
	},
	// With no scheme, it is tested with https:// before it, as one in an answer is.
	{
		pattern: patternFor('example.com', { choice: 'domain-only' }),
		typed: 'www.example.com/offer',
		address: 'https://www.example.com/offer',
		counts: true
	},
	{
		pattern: '^http://example\\.com/',
		typed: 'example.com/offer',
		address: 'https://example.com/offer',
		counts: false
	},
	{
		pattern: patternFor('example.com', { choice: 'path', path: '/accounting' }),
		typed: '  http://www.example.com/accounting/tax  ',
		address: 'http://www.example.com/accounting/tax',
		counts: true
	},
	// Ignoring case, and with no anchor of its own.
	{
		pattern: 'EXAMPLE\\.com/offer',
		typed: 'https://shop.example.COM/offers',
		address: 'https://shop.example.COM/offers',
		counts: true
	}
])('the test box with $pattern and $typed', ({ pattern, typed, address, counts }) => {
	test(`says that ${address} ${counts ? 'counts' : 'does not count'}`, () => {
		expect(testWebAddress(typed, pattern)).toEqual({ address, counts });
	});

	test('agrees with the analysis of an answer that writes it', () => {
		const { citations } = analyse(
			{ text: `See ${typed.trim()} for more.`, sourceReferences: [] },
			{
				trackedBrands: [{ id: 'brand', nameVariants: [], domains: [{ id: 'domain', pattern }] }],
				endings: []
			}
		);
		expect(citations.map((c) => c.address)).toEqual(counts ? [address] : []);
	});
});

test.for(['', '   '])('the test box says nothing of the address "%s"', (typed) => {
	expect(
		testWebAddress(typed, patternFor('example.com', { choice: 'subdomains' }))
	).toBeUndefined();
});

test('the test box says nothing with a pattern that does not compile', () => {
	expect(testWebAddress('https://example.com', '^https?://(example\\.com')).toBeUndefined();
});

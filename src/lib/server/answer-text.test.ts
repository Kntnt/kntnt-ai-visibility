import { describe, expect, it } from 'vitest';
import type { Position } from '#lib/analysis/index.ts';
import { answerText } from './answer-text.ts';
import type { CitationBehind, PositionsBehind } from './metrics.ts';

// An answer's text as the side sheet shows it: its Markdown rendered as
// HTML, or its raw text, each with the hits, the other web addresses and
// the email addresses marked where the positions say they are.

/** Where the nth occurrence of the words is in the text, counting from 0. */
function at(text: string, words: string, nth = 0): Position {
	let start = -1;
	for (let i = 0; i <= nth; i++) start = text.indexOf(words, start + 1);
	if (start === -1) throw new Error(`"${words}" is not in the text ${nth + 1} times.`);
	return { start, end: start + words.length };
}

const own = { trackedBrandId: 'own', brand: 'Example Ltd', own: true };
const competitor = { trackedBrandId: 'sample', brand: 'Sample Group', own: false };

const mention = (
	brand: typeof own,
	nameVariant: string,
	...positions: Position[]
): PositionsBehind['mentions'][number] => ({
	kind: 'mention',
	...brand,
	nameVariant,
	positions
});

const citation = (brand: typeof own, domain: string, address: string): CitationBehind => ({
	kind: 'citation',
	...brand,
	domainId: `the id of ${domain}`,
	domain,
	address
});

/** No hit, web address or email address. */
const none: PositionsBehind = { mentions: [], webAddresses: [], emailAddresses: [] };

/** A mark in the HTML: its element, classes, tooltip, whether it takes focus, and what it holds as text. */
interface FoundMark {
	element: string;
	classes: string;
	tip: string;
	focusable: boolean;
	text: string;
}

/** The marks in the HTML, in its order: each element with a tooltip. */
function marksIn(html: string): FoundMark[] {
	return [...html.matchAll(/<(mark|span|a)\b([^>]*)>/g)]
		.filter(([, , attributes]) => attributes.includes('data-tip='))
		.map((m) => {
			const [, element, attributes] = m;
			const attribute = (name: string) =>
				new RegExp(`${name}="([^"]*)"`).exec(attributes)?.[1] ?? '';
			const inside = html.slice(m.index + m[0].length, html.indexOf(`</${element}>`, m.index));
			return {
				element,
				classes: attribute('class'),
				tip: attribute('data-tip'),
				focusable: attribute('tabindex') === '0',
				text: unescaped(inside.replace(/<[^>]*>/g, ''))
			};
		});
}

const unescaped = (html: string) =>
	html
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&quot;', '"')
		.replaceAll('&#39;', "'")
		.replaceAll('&amp;', '&');

describe('the formatted text of an answer', () => {
	const formatted = (text: string, positions = none) => answerText({ text, positions }).formatted;

	it('renders headings one level down, lists, tables, links and code as GFM does', () => {
		const html = formatted(
			[
				'# Firms',
				'## Leeds',
				'###### Small print',
				'',
				'Some **bold**, *emphasis* and ~~struck~~ text,  ',
				'then `inline code`.',
				'',
				'- one',
				'- two',
				'',
				'3. three',
				'4. four',
				'',
				'- [x] done',
				'',
				'| Firm | Fee |',
				'| :--- | ---: |',
				'| A | £1 |',
				'',
				'```sh',
				'run --now',
				'```',
				'',
				'> Quoted',
				'',
				'---',
				'',
				'See [the guide](https://example.com/guide "Guide"), https://sample.test/ and <a@example.com>.'
			].join('\n')
		);

		expect(html).toContain('<h2>Firms</h2>');
		expect(html).toContain('<h3>Leeds</h3>');
		expect(html).toContain('<h6>Small print</h6>');
		expect(html).toContain(
			'<p>Some <strong>bold</strong>, <em>emphasis</em> and <del>struck</del> text,<br />\nthen <code>inline code</code>.</p>'
		);
		expect(html).toContain('<ul>\n<li>one</li>\n<li>two</li>\n</ul>');
		expect(html).toContain('<ol start="3">\n<li>three</li>\n<li>four</li>\n</ol>');
		expect(html).toContain('<li>☑ done</li>');
		expect(html).toMatch(
			/<table>\s*<thead>\s*<tr>\s*<th align="left">Firm<\/th>\s*<th align="right">Fee<\/th>\s*<\/tr>\s*<\/thead>\s*<tbody>\s*<tr>\s*<td align="left">A<\/td>\s*<td align="right">£1<\/td>\s*<\/tr>\s*<\/tbody>\s*<\/table>/
		);
		expect(html).toContain('<pre><code>run --now</code></pre>');
		expect(html).toContain('<blockquote>\n<p>Quoted</p>\n</blockquote>');
		expect(html).toContain('<hr />');
		expect(html).toContain(
			'<a href="https://example.com/guide" target="_blank" rel="noopener noreferrer">the guide</a>'
		);
		expect(html).toContain(
			'<a href="https://sample.test/" target="_blank" rel="noopener noreferrer">https://sample.test/</a>'
		);
		expect(html).toContain(
			'<a href="mailto:a@example.com" target="_blank" rel="noopener noreferrer">a@example.com</a>'
		);
	});

	it.each([
		['raw HTML', '<p>Hello <b>there</b></p>', '&lt;p&gt;Hello &lt;b&gt;there&lt;/b&gt;&lt;/p&gt;'],
		['a script', 'Hi <script>alert(1)</script>', 'Hi &lt;script&gt;alert(1)&lt;/script&gt;'],
		['an event attribute', '<img src=x onerror=alert(2)>', '&lt;img src=x onerror=alert(2)&gt;'],
		['a javascript: link', '[Click](javascript:alert(3))', '[Click](javascript:alert(3))'],
		['a link to a page of no scheme', '[Logo](/img/logo.png)', '[Logo](/img/logo.png)'],
		['an image', '![Logo](javascript:alert(4))', '![Logo](javascript:alert(4))']
	])('shows %s as text, so that nothing runs', (_, text, shown) => {
		const html = formatted(text);

		expect(html).toContain(shown);
		expect(html).not.toMatch(/<(script|img|b)\b|<[^>]*\son\w+=|href="(?!https?:|mailto:)/i);
	});

	it('shows an image as a link to it, so that it loads nothing', () => {
		expect(formatted('![The logo](https://example.com/logo.png)')).toContain(
			'<a href="https://example.com/logo.png" target="_blank" rel="noopener noreferrer">The logo</a>'
		);
	});

	it('marks a mention with its brand and name variant, the own brand’s apart from a competitor’s', () => {
		const text = 'Example Ltd and *Sample Group* lead.';
		const html = formatted(text, {
			...none,
			mentions: [
				mention(own, 'Example Ltd', at(text, 'Example Ltd')),
				mention(competitor, 'Sample Group', at(text, 'Sample Group'))
			]
		});

		expect(marksIn(html)).toEqual([
			{
				element: 'mark',
				classes: 'mark-mention mark-own',
				tip: 'Mention of Example Ltd\nname variant “Example Ltd”',
				focusable: true,
				text: 'Example Ltd'
			},
			{
				element: 'mark',
				classes: 'mark-mention',
				tip: 'Mention of Sample Group\nname variant “Sample Group”',
				focusable: true,
				text: 'Sample Group'
			}
		]);
		expect(html).toContain('<em><mark');
	});

	it('marks a citation, whether a web address or a link, with its brand, domain and address, and another web address and an email address as neither', () => {
		const text =
			'See https://example.com/a, [Sample’s page](https://sample.test/b), www.other.test and info@example.com.';
		const html = formatted(text, {
			mentions: [],
			webAddresses: [
				{
					position: at(text, 'https://example.com/a'),
					citations: [citation(own, 'example.com', 'https://example.com/a')]
				},
				{
					position: at(text, 'https://sample.test/b'),
					citations: [citation(competitor, 'sample.test', 'https://sample.test/b')]
				},
				{ position: at(text, 'www.other.test'), citations: [] }
			],
			emailAddresses: [at(text, 'info@example.com')]
		});

		expect(marksIn(html)).toEqual([
			{
				element: 'a',
				classes: 'mark-citation mark-own',
				tip: 'Citation of Example Ltd\nexample.com: https://example.com/a',
				focusable: false,
				text: 'https://example.com/a'
			},
			{
				element: 'a',
				classes: 'mark-citation',
				tip: 'Citation of Sample Group\nsample.test: https://sample.test/b',
				focusable: false,
				text: 'Sample’s page'
			},
			{
				element: 'a',
				classes: 'mark-address',
				tip: 'Web address, not one of a tracked brand’s domains',
				focusable: false,
				text: 'www.other.test'
			},
			{
				element: 'a',
				classes: 'mark-email',
				tip: 'Email address: neither a mention nor a citation',
				focusable: false,
				text: 'info@example.com'
			}
		]);
		expect(html).toContain('data-cited="cited"');
	});

	it('marks a mention in a link’s text inside the link, which takes the focus itself', () => {
		const text = '[Example Ltd](https://example.com/)';
		const html = formatted(text, {
			...none,
			mentions: [mention(own, 'Example Ltd', at(text, 'Example Ltd'))],
			webAddresses: [
				{
					position: at(text, 'https://example.com/'),
					citations: [citation(own, 'example.com', 'https://example.com/')]
				}
			]
		});

		expect(marksIn(html).map(({ element, focusable, text }) => [element, focusable, text])).toEqual(
			[
				['a', false, 'Example Ltd'],
				['mark', false, 'Example Ltd']
			]
		);
	});

	it('gives a citation of two brands both, in the own brand’s colour', () => {
		const text = 'See https://example.com/sample.';
		const html = formatted(text, {
			...none,
			webAddresses: [
				{
					position: at(text, 'https://example.com/sample'),
					citations: [
						citation(own, 'example.com', 'https://example.com/sample'),
						citation(competitor, 'example.com', 'https://example.com/sample')
					]
				}
			]
		});

		expect(marksIn(html)).toMatchObject([
			{
				classes: 'mark-citation mark-own',
				tip:
					'Citation of Example Ltd\nexample.com: https://example.com/sample\n' +
					'Citation of Sample Group\nexample.com: https://example.com/sample'
			}
		]);
	});

	it('lets the longest of overlapping marks win', () => {
		const text = 'Ask Sample Group today.';
		const html = formatted(text, {
			...none,
			mentions: [
				mention(competitor, 'Sample', at(text, 'Sample')),
				mention(competitor, 'Sample Group', at(text, 'Sample Group'))
			]
		});

		expect(marksIn(html).map((m) => [m.text, m.tip])).toEqual([
			['Sample Group', 'Mention of Sample Group\nname variant “Sample Group”']
		]);
	});

	it.each([
		['a backslash escape', 'Sample\\_Group and Example Ltd', 'Example Ltd'],
		['a character reference', 'Caf&eacute; &amp; Example Ltd', 'Example Ltd'],
		['a quote over two lines', '> Sample and\n> Example Ltd', 'Example Ltd'],
		['a list item over two lines', '- Sample and\n  Example Ltd', 'Example Ltd'],
		['a table cell', '| A |\n| - |\n| Example Ltd |', 'Example Ltd'],
		['inline code', 'Try `Example Ltd` now', 'Example Ltd'],
		['a fenced code block', '```\nExample Ltd\n```', 'Example Ltd'],
		['raw HTML', '<p>Example Ltd</p>', 'Example Ltd'],
		['a name over two lines', 'Ask Example\n   Ltd today', 'Example\n   Ltd']
	])('marks a hit where it is, after %s', (_, text, words) => {
		const html = formatted(text, {
			...none,
			mentions: [mention(own, 'Example Ltd', at(text, words))]
		});

		expect(marksIn(html).map((m) => m.text.replace(/\s+/g, ' '))).toEqual(['Example Ltd']);
	});

	it('marks a web address in a link that is shown as text', () => {
		const text = '[Click](javascript:alert(3))';
		const html = formatted(text, {
			...none,
			webAddresses: [{ position: at(text, 'javascript:alert(3)'), citations: [] }]
		});

		expect(marksIn(html)).toMatchObject([
			{ element: 'span', classes: 'mark-address', focusable: true, text: 'javascript:alert(3)' }
		]);
	});
});

describe('the raw text of an answer', () => {
	const raw = (text: string, positions = none) => answerText({ text, positions }).raw;

	it('is the text as it is, with any HTML in it as text', () => {
		expect(raw('# Hi\n\n<script>alert(1)</script> & **bold**')).toBe(
			'# Hi\n\n&lt;script&gt;alert(1)&lt;/script&gt; &amp; **bold**'
		);
	});

	it('marks the hits, web addresses and email addresses where they are, the longest of overlapping marks winning', () => {
		const text = 'Sample Group and Example Ltd: [x](https://example.com/), mail info@example.com.';
		const html = raw(text, {
			mentions: [
				mention(own, 'Example Ltd', at(text, 'Example Ltd')),
				mention(competitor, 'Sample', at(text, 'Sample')),
				mention(competitor, 'Sample Group', at(text, 'Sample Group'))
			],
			webAddresses: [
				{
					position: at(text, 'https://example.com/'),
					citations: [citation(own, 'example.com', 'https://example.com/')]
				}
			],
			emailAddresses: [at(text, 'info@example.com')]
		});

		expect(
			marksIn(html).map(({ element, classes, focusable, text }) => [
				element,
				classes,
				focusable,
				text
			])
		).toEqual([
			['mark', 'mark-mention', true, 'Sample Group'],
			['mark', 'mark-mention mark-own', true, 'Example Ltd'],
			['span', 'mark-citation mark-own', true, 'https://example.com/'],
			['span', 'mark-email', true, 'info@example.com']
		]);
		expect(html.replace(/<[^>]*>/g, '')).toBe(text);
	});
});

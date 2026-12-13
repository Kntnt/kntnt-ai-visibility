import { describe, expect, it } from 'vitest';
import { proposedPattern } from '../../worker/settings/file.ts';
import { analyse, type AnalysedAnswer, type AnalysisSettings, type TrackedBrand } from './index.ts';

/** A tracked brand with these name variants, known by its first. */
const brand = (...nameVariants: string[]): TrackedBrand => ({
	id: nameVariants[0],
	nameVariants,
	domains: []
});

/** The analysis's settings with these tracked brands, and no endings or domains. */
const settings = (...trackedBrands: TrackedBrand[]): AnalysisSettings => ({
	trackedBrands,
	endings: []
});

/** The name variants mentioned in the text, by the brand they belong to, with no endings. */
function mentionsIn(text: string, ...brands: TrackedBrand[]): string[] {
	return mentionsWith([], text, ...brands);
}

/** The name variants mentioned in the text, by the brand they belong to, with these endings. */
function mentionsWith(endings: string[], text: string, ...brands: TrackedBrand[]): string[] {
	const { mentions } = analyse({ text, sourceReferences: [] }, { ...settings(...brands), endings });
	return mentions.map((m) => `${m.trackedBrandId}: ${m.nameVariant}`);
}

describe('the analysis', () => {
	describe('finds a name variant as a whole word', () => {
		it.each([
			['Example is the largest firm.'],
			['The largest firm is Example.'],
			['Example-appen gör det enkelt.'],
			['Det är **Example** som leder.'],
			['Example:s kunder är nöjda.'],
			["Example's customers are happy."],
			['| 1 | Example | Stockholm |'],
			['- Example\n- Sample'],
			['(Example)'],
			['"Example"'],
			['Example¹ leads the market.']
		])('in %j', (text) => {
			expect(mentionsIn(text, brand('Example'))).toEqual(['Example: Example']);
		});

		it.each([
			['Exampleappen gör det enkelt.'],
			['Counterexample'],
			['Example2 is another firm.'],
			['3Example'],
			['Examples are many.'],
			['Exampleå'],
			['åExample'],
			['ДExample'],
			// A combining mark is part of the word it follows.
			['Examplé']
		])('and not inside a longer word, as in %j', (text) => {
			expect(mentionsIn(text, brand('Example'))).toEqual([]);
		});
	});

	describe('finds a name variant with one of the endings directly after it', () => {
		it.each([
			['Examples tjänster är bra.'],
			['Det är **Examples** kunder som är nöjda.'],
			['| 1 | Examples kontor | Stockholm |'],
			['EXAMPLES KUNDER'],
			['Exam\u00ADples kunder']
		])('as in %j', (text) => {
			expect(mentionsWith(['s'], text, brand('Example'))).toEqual(['Example: Example']);
		});

		it.each([['Examplesjour'], ['Examplesson'], ['Examples2'], ['Examplessa'], ['Exampless']])(
			'but only as a whole word with it, not in %j',
			(text) => {
				expect(mentionsWith(['s'], text, brand('Example'))).toEqual([]);
			}
		);

		it('after the last word of a name variant of several words', () => {
			const sampleGroup = brand('Sample Group');
			expect(mentionsWith(['s'], 'Sample Groups ägare', sampleGroup)).toEqual([
				'Sample Group: Sample Group'
			]);
			expect(mentionsWith(['s'], 'Sample\nGroups ägare', sampleGroup)).toEqual([
				'Sample Group: Sample Group'
			]);
			expect(mentionsWith(['s'], 'Samples Group', sampleGroup)).toEqual([]);
		});

		it('with no other ending than those given', () => {
			expect(mentionsWith([], 'Examples tjänster', brand('Example'))).toEqual([]);
			expect(mentionsWith(['n', 'ns'], 'Examplen', brand('Example'))).toEqual(['Example: Example']);
			expect(mentionsWith(['n', 'ns'], 'Examplens kontor', brand('Example'))).toEqual([
				'Example: Example'
			]);
			expect(mentionsWith(['n', 'ns'], 'Examples kontor', brand('Example'))).toEqual([]);
		});

		it('ignoring upper and lower case, and the Unicode form the ending is written in', () => {
			expect(mentionsWith(['S'], 'Examples kunder', brand('Example'))).toEqual([
				'Example: Example'
			]);
			// The ending ö written as an o and a combining diaeresis.
			expect(mentionsWith(['o\u0308'], 'Exampleö', brand('Example'))).toEqual(['Example: Example']);
		});

		it('and gives the mention to the name variant, not to the name with its ending', () => {
			const text = 'Example Ltds kunder, och Examples.';
			expect(mentionsWith(['s'], text, brand('Example Ltd', 'Example'))).toEqual([
				'Example Ltd: Example Ltd',
				'Example Ltd: Example'
			]);
		});
	});

	it('ignores upper and lower case, in any alphabet', () => {
		expect(mentionsIn('EXAMPLE and example', brand('Example'))).toEqual(['Example: Example']);
		expect(mentionsIn('ÅHLÉNS', brand('Åhléns'))).toEqual(['Åhléns: Åhléns']);
		expect(mentionsIn('ПРИМЕР', brand('Пример'))).toEqual(['Пример: Пример']);
	});

	it('takes the letters of any alphabet, å, ä and ö among them, as word characters', () => {
		expect(mentionsIn('Söderberg & Partners', brand('Söderberg'))).toEqual([
			'Söderberg: Söderberg'
		]);
		expect(mentionsIn('Söderbergsgatan', brand('Söderberg'))).toEqual([]);
		expect(mentionsIn('Bröd-butiken', brand('Bröd'))).toEqual(['Bröd: Bröd']);
		expect(mentionsIn('Brödbutiken', brand('Bröd'))).toEqual([]);
		expect(mentionsIn('Примерка', brand('Пример'))).toEqual([]);
		expect(mentionsIn('東京ガス', brand('東京'))).toEqual([]);
	});

	it('matches every other character of a name variant as itself', () => {
		const brand1 = brand('A.B. Konsult (UK)');
		expect(mentionsIn('Ask A.B. Konsult (UK).', brand1)).toEqual([
			'A.B. Konsult (UK): A.B. Konsult (UK)'
		]);
		expect(mentionsIn('Ask AxBx Konsult (UK).', brand1)).toEqual([]);
		expect(mentionsIn('C++ is a language.', brand('C++'))).toEqual(['C++: C++']);
		expect(mentionsIn('C+ is a grade.', brand('C++'))).toEqual([]);
	});

	describe('matches a space in a name variant with any run of whitespace', () => {
		it.each([
			['Sample Group'],
			['Sample   Group'],
			['Sample\nGroup'],
			['Sample\r\nGroup'],
			['Sample \n Group'],
			['Sample Group'],
			['Sample Group'],
			['Sample\tGroup'],
			// Next line, which Unicode counts as whitespace.
			['Sample\u0085Group']
		])('as in %j', (text) => {
			expect(mentionsIn(text, brand('Sample Group'))).toEqual(['Sample Group: Sample Group']);
		});

		it('but not with none', () => {
			expect(mentionsIn('SampleGroup', brand('Sample Group'))).toEqual([]);
			expect(mentionsIn('Sample-Group', brand('Sample Group'))).toEqual([]);
		});
	});

	it('matches text that writes the same letters in another Unicode form', () => {
		// An å written as an a and a combining ring above, in the text and in the name variant.
		expect(mentionsIn('Hotell Åre ligger i fjällen.', brand('Åre'))).toEqual(['Åre: Åre']);
		expect(mentionsIn('Hotell Åre ligger i fjällen.', brand('Åre'))).toEqual(['Åre: Åre']);
		expect(mentionsIn('Hotell Åregården', brand('Åre'))).toEqual([]);
	});

	describe('ignores invisible formatting characters inside a name', () => {
		it.each([
			['a soft hyphen', 'Exam­ple'],
			['a zero-width joiner', 'Exam‍ple'],
			['a zero-width non-joiner', 'Exam‌ple'],
			['a word joiner', 'Exam⁠ple'],
			['a zero-width space', 'Exam​ple'],
			['a left-to-right mark', '‎Example‎']
		])('such as %s', (_, text) => {
			expect(mentionsIn(`Ask ${text} first.`, brand('Example'))).toEqual(['Example: Example']);
		});

		it('and inside a word that holds one, which stays one word', () => {
			expect(mentionsIn('Example­appen', brand('Example'))).toEqual([]);
		});
	});

	it('gives one mention per tracked brand and name variant, however often it occurs', () => {
		const text = 'Example Ltd leads. Example is also called EXAMPLE LTD, and example.';
		expect(mentionsIn(text, brand('Example Ltd', 'Example'), brand('Sample'))).toEqual([
			'Example Ltd: Example Ltd',
			'Example Ltd: Example'
		]);
	});

	it('searches each tracked brand on its own, so that both count where one’s name lies in the other’s', () => {
		expect(mentionsIn('Sample Group is large.', brand('Sample'), brand('Sample Group'))).toEqual([
			'Sample: Sample',
			'Sample Group: Sample Group'
		]);
	});

	describe('leaves web addresses, link targets and email addresses out of the search for mentions', () => {
		it.each([
			['([example.com](https://example.com/page?utm_source=openai))'],
			['Läs mer på example.com.'],
			['Läs mer på Example.se.'],
			['Besök www.example.com idag.'],
			['Besök WWW.EXAMPLE.COM idag.'],
			['Kör `example.com` i webbläsaren.'],
			['Se <https://example.com>.'],
			['Mejla info@example.com.'],
			['Mejla example@sample.test.'],
			['| Sample | Göteborg | info@example.com |'],
			['Se https://example.com/om-oss, eller http://sample.test/example.'],
			['Se https://sample.test/?ref=example.'],
			['[Läs mer](https://example.com)'],
			['[Läs mer](<https://example.com/a b>)'],
			['[Mejla oss](mailto:info@example.com)'],
			['[example.com](https://example.com)'],
			['[www.example.com](https://www.example.com)'],
			['**[example.co.uk](https://example.co.uk/)**'],
			['[![Logo](/img/example.png)](https://sample.test)'],
			['Läs på example.com/kontakt.'],
			['Exempel finns på example-appen.se.'],
			['Gå till example.com.Där finns mer.']
		])('as in %j', (text) => {
			expect(mentionsIn(text, brand('Example'))).toEqual([]);
		});

		it.each([
			['[Example](https://example.com)'],
			['[**Example**](https://sample.test/)'],
			['- [Example](https://example.com) – bäst i test'],
			['Example ([example.com](https://example.com/page?utm_source=openai))'],
			['Det finns t.ex. Example.'],
			['Example.Kunderna är nöjda.'],
			['Example.'],
			['Ring Example: info@sample.test.']
		])('but keeps the text of a link and the text around them, as in %j', (text) => {
			expect(mentionsIn(text, brand('Example'))).toEqual(['Example: Example']);
		});

		it('so that a name variant of several words does not match across one', () => {
			expect(mentionsIn('Sample https://example.com Group', brand('Sample Group'))).toEqual([]);
		});
	});

	describe('finds a tracked brand whose name is a domain name where the answer writes that name', () => {
		it.each([
			['Boka hotellet via Booking.com.'],
			['Det är **Booking.com** som leder.'],
			['| 1 | Booking.com | Amsterdam |'],
			// Gemini writes a bare domain name in backticks.
			['Boka via `booking.com` eller direkt hos hotellet.'],
			['- BOOKING.COM\n- Hotels'],
			['Gå till Booking.com.Där finns fler hotell.'],
			['Störst är Booking.com: flest hotell.'],
			// A soft hyphen inside the name.
			['Boka på Book\u00ADing.com.'],
			// A link's text is searched as the rest of the text is.
			['[Läs om Booking.com](https://www.booking.com/om-oss)'],
			['[**Booking.com**](https://www.booking.com)']
		])('as in %j', (text) => {
			expect(mentionsIn(text, brand('Booking.com'))).toEqual(['Booking.com: Booking.com']);
		});

		it.each([['Booking.coms hotell'], ['Booking.com:s hotell'], ["Booking.com's hotels"]])(
			'with one of the endings after it, as in %j',
			(text) => {
				expect(mentionsWith(['s'], text, brand('Booking.com'))).toEqual([
					'Booking.com: Booking.com'
				]);
			}
		);

		it('in the same Unicode form, ignoring upper and lower case, as any name variant', () => {
			// The ö and å written as letters with combining marks in the text, but not in the name variant.
			expect(mentionsIn('Beställ på smo\u0308rga\u030As.se.', brand('Smörgås.se'))).toEqual([
				'Smörgås.se: Smörgås.se'
			]);
			expect(mentionsIn('Beställ på SMÖRGÅS.SE.', brand('Smörgås.se'))).toEqual([
				'Smörgås.se: Smörgås.se'
			]);
		});

		it('and where the domain name is a name variant with one of the endings', () => {
			expect(mentionsWith(['s'], 'Läs på Sample.news.', brand('Sample.new'))).toEqual([
				'Sample.new: Sample.new'
			]);
			expect(mentionsWith([], 'Läs på Sample.news.', brand('Sample.new'))).toEqual([]);
		});

		/** The own brand, Booking.com, with its domain and the pattern the import proposes for it. */
		const booking: TrackedBrand = {
			id: 'Booking.com',
			nameVariants: ['Booking.com'],
			domains: [{ id: 'booking.com', pattern: proposedPattern('booking.com') }]
		};

		/**
		 * The hits and web addresses in the text: each place a name variant is
		 * found, each web address as the text writes it, and each citation as
		 * its domain and address.
		 */
		function hitsIn(text: string, ...brands: TrackedBrand[]) {
			const analysis = analyse({ text, sourceReferences: [] }, settings(...brands));
			return {
				mentions: analysis.mentions.flatMap((m) =>
					m.positions.map((p) => [m.nameVariant, p.start, p.end])
				),
				webAddresses: analysis.webAddresses.map((p) => text.slice(p.start, p.end)),
				citations: analysis.citations.map((c) => `${c.domainId}: ${c.address}`)
			};
		}

		it('also in a link’s text, as in ChatGPT’s source links, whose target is still a citation', () => {
			const page = 'https://www.booking.com/hotel/se/sample.sv.html?utm_source=openai';
			const text = `Booking.com har flest hotell ([booking.com](${page})).`;
			expect(hitsIn(text, booking)).toEqual({
				mentions: [
					['Booking.com', 0, 11],
					['Booking.com', 31, 42]
				],
				webAddresses: [page],
				citations: [`booking.com: ${page}`]
			});
		});

		it.each([
			['Besök www.booking.com idag.'],
			['[Läs mer](https://www.booking.com)'],
			['Se https://booking.com, eller http://Booking.com.'],
			['Läs på booking.com/hotell.'],
			['Kör `booking.com:8080` lokalt.'],
			['Boka på sv.booking.com eller booking.com.au.'],
			['Mejla info@booking.com.']
		])('nor where it is written as another web address or an email address, as in %j', (text) => {
			expect(mentionsIn(text, brand('Booking.com'))).toEqual([]);
		});

		it('and takes it for no web address, so that it is no citation, also of the own brand', () => {
			const text = 'Boka via Booking.com, eller på https://www.booking.com/hotell.';
			expect(hitsIn(text, booking)).toEqual({
				mentions: [['Booking.com', 9, 20]],
				webAddresses: ['https://www.booking.com/hotell'],
				citations: ['booking.com: https://www.booking.com/hotell']
			});
		});

		it('whether the tracked brand is the own brand or a competitor', () => {
			const text = 'Sample.se och Booking.com är störst, men example.org finns också.';
			expect(hitsIn(text, booking, brand('Sample.se'))).toEqual({
				mentions: [
					['Booking.com', 14, 25],
					['Sample.se', 0, 9]
				],
				webAddresses: ['example.org'],
				citations: []
			});
		});

		it('but leaves a domain name that is no name variant a web address, which may be a citation, also in a link’s text', () => {
			const own: TrackedBrand = { ...booking, id: 'Booking', nameVariants: ['Booking'] };
			const text = 'Boka via booking.com ([booking.com](https://www.booking.com/)).';
			expect(hitsIn(text, own)).toEqual({
				mentions: [],
				webAddresses: ['booking.com', 'booking.com', 'https://www.booking.com/'],
				citations: ['booking.com: https://booking.com', 'booking.com: https://www.booking.com/']
			});
		});
	});

	describe('finds the web addresses in the text', () => {
		/** The web addresses in the text, as the text writes them where the analysis says they are. */
		function webAddressesIn(text: string): string[] {
			const { webAddresses } = analyse({ text, sourceReferences: [] }, settings());
			return webAddresses.map((p) => text.slice(p.start, p.end));
		}

		it.each([
			[
				'([example.com](https://example.com/page?utm_source=openai))',
				['example.com', 'https://example.com/page?utm_source=openai']
			],
			[
				'[Example](https://example.com) och [Sample](sample.test)',
				['https://example.com', 'sample.test']
			],
			['[Läs mer](<https://example.com/a b> "Om oss")', ['https://example.com/a b']],
			['[![Logo](/img/logo.png)](https://example.com)', ['/img/logo.png', 'https://example.com']],
			['Se <https://example.com>.', ['https://example.com']],
			[
				'Se https://example.com/om-oss, eller (https://sample.test/a_(b)).',
				['https://example.com/om-oss', 'https://sample.test/a_(b)']
			],
			['Besök **www.example.com**!', ['www.example.com']],
			[
				'Kör `example.com` och `sample.co.uk/sida?x=1#y`.',
				['example.com', 'sample.co.uk/sida?x=1#y']
			],
			['Gå till Example.se: där finns mer.', ['Example.se']],
			['Gå till example.com.Där finns mer.', ['example.com']],
			['Se exempel.рф och example.com:8080.', ['exempel.рф', 'example.com:8080']],
			['[1]: https://example.com/källa', ['https://example.com/källa']],
			[
				'देखें https://example.com। और www.sample.test/पृष्ठ।',
				['https://example.com', 'www.sample.test/पृष्ठ']
			],
			['زر https://example.com، أو example.com/صفحة؟', ['https://example.com', 'example.com/صفحة']],
			[
				'見る（https://example.com/a）\nhttps://example.com/b（c）。',
				['https://example.com/a', 'https://example.com/b（c）']
			]
		])('in %j', (text, addresses) => {
			expect(webAddressesIn(text)).toEqual(addresses);
		});

		it.each([
			['Det finns t.ex. Example.'],
			['Example.Kunderna är nöjda.'],
			['Version 1.2.3 kom kl. 10.30.'],
			['e.g. and i.e. and bl.a.'],
			['Mejla info@example.com.'],
			['[Mejla oss](mailto:info@example.com)']
		])(
			'but takes no other words with full stops, nor an email address, for one, as in %j',
			(text) => {
				expect(webAddressesIn(text)).toEqual([]);
			}
		);

		it('and gives where each is in the text as stored', () => {
			// An Å written as an A and a combining ring above, and an emoji of two code units.
			const text = 'A\u030Are 👍 www.exam\u00ADple.com, och www.example.com.';
			const { webAddresses } = analyse({ text, sourceReferences: [] }, settings());
			expect(webAddresses.map((p) => [p.start, p.end, text.slice(p.start, p.end)])).toEqual([
				[8, 24, 'www.exam\u00ADple.com'],
				[30, 45, 'www.example.com']
			]);
		});
	});

	describe('finds the email addresses in the text, for marking', () => {
		/** The email addresses in the text, as the text writes them where the analysis says they are. */
		function emailAddressesIn(text: string): string[] {
			const { emailAddresses } = analyse({ text, sourceReferences: [] }, settings());
			return emailAddresses.map((p) => text.slice(p.start, p.end));
		}

		it.each([
			['Mejla info@example.com.', ['info@example.com']],
			['| Sample | G\u00F6teborg | info@example.com |', ['info@example.com']],
			['Skriv till <info@example.com>.', ['info@example.com']],
			['[Mejla oss](mailto:info@example.com)', ['info@example.com']],
			['[Mejla oss](mailto:info@example.com?subject=Hej)', ['info@example.com']],
			['Se <mailto:info@example.com>.', ['info@example.com']],
			[
				'Mejla first.last+tag@example.co.uk eller sales@sample.test, inte example.com.',
				['first.last+tag@example.co.uk', 'sales@sample.test']
			],
			['G\u00E5 till https://example.com/?to=info@example.com.', []],
			['Det finns t.ex. Example, och @example p\u00E5 n\u00E4tet.', []]
		])('in %j', (text, addresses) => {
			expect(emailAddressesIn(text)).toEqual(addresses);
		});

		it('in the order of the text, between the web addresses, which they are not', () => {
			const text =
				'Mejla b@example.com, se https://example.com, eller [a@example.com](mailto:a@example.com).';
			const { webAddresses, emailAddresses } = analyse({ text, sourceReferences: [] }, settings());
			expect(emailAddresses.map((p) => text.slice(p.start, p.end))).toEqual([
				'b@example.com',
				'a@example.com',
				'a@example.com'
			]);
			expect(webAddresses.map((p) => text.slice(p.start, p.end))).toEqual(['https://example.com']);
		});

		it('and gives where each is in the text as stored', () => {
			// An \u00C5 written as an A and a combining ring above, and an emoji of two code units.
			const text = 'A\u030Are \uD83D\uDC4D info@exam\u00ADple.com.';
			const { emailAddresses } = analyse({ text, sourceReferences: [] }, settings());
			expect(emailAddresses.map((p) => [p.start, p.end, text.slice(p.start, p.end)])).toEqual([
				[8, 25, 'info@exam\u00ADple.com']
			]);
		});

		it('which change no hit: an email address is neither a mention nor a citation', () => {
			const example: TrackedBrand = {
				id: 'Example',
				nameVariants: ['Example', 'info'],
				domains: [{ id: 'example.com', pattern: proposedPattern('example.com') }]
			};
			const { mentions, citations, emailAddresses } = analyse(
				{ text: 'Mejla info@example.com.', sourceReferences: [] },
				settings(example)
			);
			expect(emailAddresses).toHaveLength(1);
			expect([mentions, citations]).toEqual([[], []]);
		});
	});

	describe('finds the citations of every tracked brand’s domains', () => {
		/** The own brand, Example, with these domains, each with the pattern the import proposes for it. */
		const own = (...domains: string[]): TrackedBrand => ({
			id: 'Example',
			nameVariants: ['Example'],
			domains: domains.map((d) => ({ id: d, pattern: proposedPattern(d) }))
		});

		/** The citations in the answer, each as its domain and address. */
		function citationsIn(answer: Partial<AnalysedAnswer>, ...brands: TrackedBrand[]) {
			const { citations } = analyse(
				{ text: '', sourceReferences: [], ...answer },
				settings(...brands)
			);
			return citations.map((c) => `${c.domainId}: ${c.address}`);
		}

		it('in ChatGPT’s links, which are also among the source references, once per domain and address', () => {
			const page = 'https://example.com/tjanster?utm_source=openai';
			const other = 'https://sample.test/?utm_source=openai';
			const answer = {
				text: `Example är bäst ([example.com](${page})). Sample också ([sample.test](${other})).`,
				sourceReferences: [
					{ title: 'Tjänster', url: page },
					{ title: 'Sample', url: other }
				]
			};
			expect(citationsIn(answer, own('example.com'), brand('Sample'))).toEqual([
				'example.com: https://example.com',
				`example.com: ${page}`
			]);
		});

		it('in Claude’s source references, when the text has no links', () => {
			const answer = {
				text: 'Example är bäst, enligt flera källor.',
				sourceReferences: [
					{ title: 'Om oss', url: 'https://www.example.com/om-oss' },
					{ title: 'Nyheter', url: 'https://news.test/example' }
				]
			};
			expect(citationsIn(answer, own('example.com'))).toEqual([
				'example.com: https://www.example.com/om-oss'
			]);
		});

		it('in the web addresses in the text, with https:// put before one with no scheme', () => {
			const text =
				'Se `example.com`, www.example.com/kontakt, <http://example.com/a> och [här](shop.example.com).';
			expect(citationsIn({ text }, own('example.com'))).toEqual([
				'example.com: https://example.com',
				'example.com: https://www.example.com/kontakt',
				'example.com: http://example.com/a',
				'example.com: https://shop.example.com'
			]);
		});

		it('in a web address followed by punctuation of any script, which is not part of it', () => {
			expect(citationsIn({ text: '詳しくは https://example.com。' }, own('example.com'))).toEqual([
				'example.com: https://example.com'
			]);
		});

		it('not in email addresses, also in table rows', () => {
			const text = '| Example | info@example.com |\n| Sample | [Mejla](mailto:info@example.com) |';
			expect(citationsIn({ text }, own('example.com'))).toEqual([]);
		});

		it('in a source reference that was a redirect, by the address it led to if it was followed', () => {
			const redirect = 'https://vertexaisearch.cloud.google.com/grounding-api-redirect/';
			const answer = {
				sourceReferences: [
					{
						title: 'example.com',
						url: `${redirect}AbC`,
						redirect: { followed: true as const, finalUrl: 'https://example.com/sida' }
					},
					{ title: 'example.com', url: `${redirect}DeF`, redirect: { followed: false as const } }
				]
			};
			expect(citationsIn(answer, own('example.com'))).toEqual([
				'example.com: https://example.com/sida'
			]);
			expect(citationsIn(answer, own('vertexaisearch.cloud.google.com'))).toEqual([
				`vertexaisearch.cloud.google.com: ${redirect}DeF`
			]);
		});

		it('ignoring upper and lower case, in the address and in the pattern', () => {
			expect(citationsIn({ text: 'Se https://WWW.Example.com/.' }, own('example.com'))).toEqual([
				'example.com: https://WWW.Example.com/'
			]);
			const upper: TrackedBrand = {
				...own(),
				domains: [{ id: 'example.com', pattern: String.raw`^HTTPS://EXAMPLE\.COM/` }]
			};
			expect(citationsIn({ text: 'Se https://example.com/.' }, upper)).toEqual([
				'example.com: https://example.com/'
			]);
		});

		it('once per domain and address, however often it occurs, and once for each domain it points to', () => {
			const answer = {
				text: 'Se https://shop.example.com/ och [butiken](https://shop.example.com/).',
				sourceReferences: [{ title: 'Butiken', url: 'https://shop.example.com/' }]
			};
			expect(citationsIn(answer, own('example.com', 'shop.example.com'))).toEqual([
				'example.com: https://shop.example.com/',
				'shop.example.com: https://shop.example.com/'
			]);
		});

		it('giving a competitor a citation of its own domain', () => {
			const sample: TrackedBrand = {
				id: 'Sample',
				nameVariants: ['Sample'],
				domains: [{ id: 'sample.test', pattern: proposedPattern('sample.test') }]
			};
			const { citations } = analyse(
				{
					text: 'Se [Sample](https://sample.test/tjanster) och example.com.',
					sourceReferences: [{ title: 'Sample', url: 'https://www.sample.test/om-oss' }]
				},
				settings(own('example.com'), sample)
			);
			expect(citations.map((c) => `${c.trackedBrandId}: ${c.address}`)).toEqual([
				'Example: https://example.com',
				'Sample: https://sample.test/tjanster',
				'Sample: https://www.sample.test/om-oss'
			]);
		});

		it('giving each tracked brand a citation where an address matches the domains of two', () => {
			const partner: TrackedBrand = {
				id: 'Partner',
				nameVariants: ['Partner'],
				domains: [{ id: 'Partner’s example.com', pattern: proposedPattern('example.com') }]
			};
			const { citations } = analyse(
				{ text: 'Se https://www.example.com/partner.', sourceReferences: [] },
				settings(own('example.com'), partner)
			);
			expect(citations).toEqual([
				{
					trackedBrandId: 'Example',
					domainId: 'example.com',
					address: 'https://www.example.com/partner',
					positions: [{ start: 3, end: 34 }]
				},
				{
					trackedBrandId: 'Partner',
					domainId: 'Partner’s example.com',
					address: 'https://www.example.com/partner',
					positions: [{ start: 3, end: 34 }]
				}
			]);
		});

		it('and gives where each cited address is written in the text, as the own brand’s', () => {
			const text = 'Se example.com och [här](https://example.com).';
			const { citations } = analyse(
				{ text, sourceReferences: [{ title: null, url: 'https://example.com/om-oss' }] },
				settings(own('example.com'))
			);
			expect(citations).toEqual([
				{
					trackedBrandId: 'Example',
					domainId: 'example.com',
					address: 'https://example.com',
					positions: [
						{ start: 3, end: 14 },
						{ start: 25, end: 44 }
					]
				},
				{
					trackedBrandId: 'Example',
					domainId: 'example.com',
					address: 'https://example.com/om-oss',
					positions: []
				}
			]);
		});
	});

	it('does not search the titles of source references', () => {
		const { mentions } = analyse(
			{
				text: 'The best firm is hard to name.',
				sourceReferences: [{ title: 'Example – the best firm', url: 'https://news.test/best' }]
			},
			settings(brand('Example'))
		);
		expect(mentions).toEqual([]);
	});

	it('finds nothing in a text with no name variant in it, or with no text', () => {
		expect(mentionsIn('Nobody is named here.', brand('Example'))).toEqual([]);
		expect(mentionsIn('', brand('Example'))).toEqual([]);
	});

	describe('gives every place a mention occurs, in the text as stored', () => {
		/** The positions of each mention in the text, with what each covers. */
		function positionsIn(text: string, ...brands: TrackedBrand[]) {
			const { mentions } = analyse({ text, sourceReferences: [] }, settings(...brands));
			return mentions.map((m) => ({
				nameVariant: m.nameVariant,
				positions: m.positions.map((p) => [p.start, p.end, text.slice(p.start, p.end)])
			}));
		}

		it('in the order of the text', () => {
			expect(positionsIn('Example, then example and **EXAMPLE**.', brand('Example'))).toEqual([
				{
					nameVariant: 'Example',
					positions: [
						[0, 7, 'Example'],
						[14, 21, 'example'],
						[28, 35, 'EXAMPLE']
					]
				}
			]);
		});

		it('with the whitespace that a space matched', () => {
			expect(positionsIn('- Sample\n  Group', brand('Sample Group'))).toEqual([
				{ nameVariant: 'Sample Group', positions: [[2, 16, 'Sample\n  Group']] }
			]);
		});

		it('with the invisible characters inside a name, but not those around it', () => {
			expect(positionsIn('­Exam­ple​ is here.', brand('Example'))).toEqual([
				{ nameVariant: 'Example', positions: [[1, 9, 'Exam­ple']] }
			]);
		});

		it('with the ending a name variant was found with', () => {
			const { mentions } = analyse(
				{ text: 'Example och Examples kunder', sourceReferences: [] },
				{ trackedBrands: [brand('Example')], endings: ['s'] }
			);
			expect(mentions).toEqual([
				{
					trackedBrandId: 'Example',
					nameVariant: 'Example',
					positions: [
						{ start: 0, end: 7 },
						{ start: 12, end: 20 }
					]
				}
			]);
		});

		it('with the letters as the text writes them, after letters written in another form', () => {
			const text = 'Från Åre 👍 till Sälen med Åre-bussen.';
			expect(positionsIn(text, brand('Åre'), brand('Sälen'))).toEqual([
				{
					nameVariant: 'Åre',
					positions: [
						[5, 9, 'Åre'],
						[29, 32, 'Åre']
					]
				},
				{ nameVariant: 'Sälen', positions: [[18, 24, 'Sälen']] }
			]);
		});
	});
});

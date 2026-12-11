import { describe, expect, it } from 'vitest';
import { analyse, type AnalysisSettings, type TrackedCompany } from './index.ts';

/** A tracked company with these name variants, known by its first. */
const company = (...nameVariants: string[]): TrackedCompany => ({
	id: nameVariants[0],
	nameVariants,
	domains: []
});

/** The analysis's settings with these tracked companies, and no endings or domains. */
const settings = (...trackedCompanies: TrackedCompany[]): AnalysisSettings => ({
	trackedCompanies,
	endings: []
});

/** The name variants mentioned in the text, by the company they belong to, with no endings. */
function mentionsIn(text: string, ...companies: TrackedCompany[]): string[] {
	return mentionsWith([], text, ...companies);
}

/** The name variants mentioned in the text, by the company they belong to, with these endings. */
function mentionsWith(endings: string[], text: string, ...companies: TrackedCompany[]): string[] {
	const { mentions } = analyse(
		{ text, sourceReferences: [] },
		{ ...settings(...companies), endings }
	);
	return mentions.map((m) => `${m.trackedCompanyId}: ${m.nameVariant}`);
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
			expect(mentionsIn(text, company('Example'))).toEqual(['Example: Example']);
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
			expect(mentionsIn(text, company('Example'))).toEqual([]);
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
			expect(mentionsWith(['s'], text, company('Example'))).toEqual(['Example: Example']);
		});

		it.each([['Examplesjour'], ['Examplesson'], ['Examples2'], ['Examplessa'], ['Exampless']])(
			'but only as a whole word with it, not in %j',
			(text) => {
				expect(mentionsWith(['s'], text, company('Example'))).toEqual([]);
			}
		);

		it('after the last word of a name variant of several words', () => {
			const sampleGroup = company('Sample Group');
			expect(mentionsWith(['s'], 'Sample Groups ägare', sampleGroup)).toEqual([
				'Sample Group: Sample Group'
			]);
			expect(mentionsWith(['s'], 'Sample\nGroups ägare', sampleGroup)).toEqual([
				'Sample Group: Sample Group'
			]);
			expect(mentionsWith(['s'], 'Samples Group', sampleGroup)).toEqual([]);
		});

		it('with no other ending than those given', () => {
			expect(mentionsWith([], 'Examples tjänster', company('Example'))).toEqual([]);
			expect(mentionsWith(['n', 'ns'], 'Examplen', company('Example'))).toEqual([
				'Example: Example'
			]);
			expect(mentionsWith(['n', 'ns'], 'Examplens kontor', company('Example'))).toEqual([
				'Example: Example'
			]);
			expect(mentionsWith(['n', 'ns'], 'Examples kontor', company('Example'))).toEqual([]);
		});

		it('ignoring upper and lower case, and the Unicode form the ending is written in', () => {
			expect(mentionsWith(['S'], 'Examples kunder', company('Example'))).toEqual([
				'Example: Example'
			]);
			// The ending ö written as an o and a combining diaeresis.
			expect(mentionsWith(['o\u0308'], 'Exampleö', company('Example'))).toEqual([
				'Example: Example'
			]);
		});

		it('and gives the mention to the name variant, not to the name with its ending', () => {
			const text = 'Example Ltds kunder, och Examples.';
			expect(mentionsWith(['s'], text, company('Example Ltd', 'Example'))).toEqual([
				'Example Ltd: Example Ltd',
				'Example Ltd: Example'
			]);
		});
	});

	it('ignores upper and lower case, in any alphabet', () => {
		expect(mentionsIn('EXAMPLE and example', company('Example'))).toEqual(['Example: Example']);
		expect(mentionsIn('ÅHLÉNS', company('Åhléns'))).toEqual(['Åhléns: Åhléns']);
		expect(mentionsIn('ПРИМЕР', company('Пример'))).toEqual(['Пример: Пример']);
	});

	it('takes the letters of any alphabet, å, ä and ö among them, as word characters', () => {
		expect(mentionsIn('Söderberg & Partners', company('Söderberg'))).toEqual([
			'Söderberg: Söderberg'
		]);
		expect(mentionsIn('Söderbergsgatan', company('Söderberg'))).toEqual([]);
		expect(mentionsIn('Bröd-butiken', company('Bröd'))).toEqual(['Bröd: Bröd']);
		expect(mentionsIn('Brödbutiken', company('Bröd'))).toEqual([]);
		expect(mentionsIn('Примерка', company('Пример'))).toEqual([]);
		expect(mentionsIn('東京ガス', company('東京'))).toEqual([]);
	});

	it('matches every other character of a name variant as itself', () => {
		const company1 = company('A.B. Konsult (UK)');
		expect(mentionsIn('Ask A.B. Konsult (UK).', company1)).toEqual([
			'A.B. Konsult (UK): A.B. Konsult (UK)'
		]);
		expect(mentionsIn('Ask AxBx Konsult (UK).', company1)).toEqual([]);
		expect(mentionsIn('C++ is a language.', company('C++'))).toEqual(['C++: C++']);
		expect(mentionsIn('C+ is a grade.', company('C++'))).toEqual([]);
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
			['Sample\tGroup']
		])('as in %j', (text) => {
			expect(mentionsIn(text, company('Sample Group'))).toEqual(['Sample Group: Sample Group']);
		});

		it('but not with none', () => {
			expect(mentionsIn('SampleGroup', company('Sample Group'))).toEqual([]);
			expect(mentionsIn('Sample-Group', company('Sample Group'))).toEqual([]);
		});
	});

	it('matches text that writes the same letters in another Unicode form', () => {
		// An å written as an a and a combining ring above, in the text and in the name variant.
		expect(mentionsIn('Hotell Åre ligger i fjällen.', company('Åre'))).toEqual(['Åre: Åre']);
		expect(mentionsIn('Hotell Åre ligger i fjällen.', company('Åre'))).toEqual(['Åre: Åre']);
		expect(mentionsIn('Hotell Åregården', company('Åre'))).toEqual([]);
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
			expect(mentionsIn(`Ask ${text} first.`, company('Example'))).toEqual(['Example: Example']);
		});

		it('and inside a word that holds one, which stays one word', () => {
			expect(mentionsIn('Example­appen', company('Example'))).toEqual([]);
		});
	});

	it('gives one mention per tracked company and name variant, however often it occurs', () => {
		const text = 'Example Ltd leads. Example is also called EXAMPLE LTD, and example.';
		expect(mentionsIn(text, company('Example Ltd', 'Example'), company('Sample'))).toEqual([
			'Example Ltd: Example Ltd',
			'Example Ltd: Example'
		]);
	});

	it('searches each tracked company on its own, so that both count where one’s name lies in the other’s', () => {
		expect(
			mentionsIn('Sample Group is large.', company('Sample'), company('Sample Group'))
		).toEqual(['Sample: Sample', 'Sample Group: Sample Group']);
	});

	it('does not search the titles of source references', () => {
		const { mentions } = analyse(
			{
				text: 'The best firm is hard to name.',
				sourceReferences: [{ title: 'Example – the best firm', url: 'https://news.test/best' }]
			},
			settings(company('Example'))
		);
		expect(mentions).toEqual([]);
	});

	it('finds nothing in a text with no name variant in it, or with no text', () => {
		expect(mentionsIn('Nobody is named here.', company('Example'))).toEqual([]);
		expect(mentionsIn('', company('Example'))).toEqual([]);
	});

	describe('gives every place a mention occurs, in the text as stored', () => {
		/** The positions of each mention in the text, with what each covers. */
		function positionsIn(text: string, ...companies: TrackedCompany[]) {
			const { mentions } = analyse({ text, sourceReferences: [] }, settings(...companies));
			return mentions.map((m) => ({
				nameVariant: m.nameVariant,
				positions: m.positions.map((p) => [p.start, p.end, text.slice(p.start, p.end)])
			}));
		}

		it('in the order of the text', () => {
			expect(positionsIn('Example, then example and **EXAMPLE**.', company('Example'))).toEqual([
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
			expect(positionsIn('- Sample\n  Group', company('Sample Group'))).toEqual([
				{ nameVariant: 'Sample Group', positions: [[2, 16, 'Sample\n  Group']] }
			]);
		});

		it('with the invisible characters inside a name, but not those around it', () => {
			expect(positionsIn('­Exam­ple​ is here.', company('Example'))).toEqual([
				{ nameVariant: 'Example', positions: [[1, 9, 'Exam­ple']] }
			]);
		});

		it('with the ending a name variant was found with', () => {
			const { mentions } = analyse(
				{ text: 'Example och Examples kunder', sourceReferences: [] },
				{ trackedCompanies: [company('Example')], endings: ['s'] }
			);
			expect(mentions).toEqual([
				{
					trackedCompanyId: 'Example',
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
			expect(positionsIn(text, company('Åre'), company('Sälen'))).toEqual([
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

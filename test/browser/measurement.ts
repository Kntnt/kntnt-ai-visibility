import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PgBoss } from 'pg-boss';
import type { SourceReference } from '#lib/analysis/index.ts';
import type { Days } from '#lib/days.ts';
import type { FinishReason } from '#lib/server/db/collection.schema.ts';
import type { ChangeKind } from '#lib/server/db/schema.ts';
import { organisation as organisationTable } from '#lib/server/db/schema.ts';
import { createLog } from '#lib/server/log.ts';
import { attemptTimeout } from '../../src/worker/calls.ts';
import type { Context } from '../../src/worker/command.ts';
import { importSettings } from '../../src/worker/commands/import.ts';
import { proposedPattern } from '../../src/worker/settings/file.ts';
import { providers } from '../../src/worker/providers.ts';
import { storeAnswers } from '../answers.ts';
import type { TestDatabase } from '../database.ts';
import {
	brand,
	domain,
	groupings,
	organisationSettings,
	provider,
	question,
	scheduleSettings
} from '../settings-file.ts';

// The measurement that the browser tests of the Overview's figures start
// from, in the template `measurement`: an organisation whose settings were
// imported by the real import at fixed times, and answers stored on fixed
// days over two years, from 1 July 2024 to 29 June 2026, and analysed by the
// real analysis, so that a period has a year earlier and a previous period
// with answers.
//
// A test's expected figures come from this description of the answers, not
// from the metrics module: it counts the answers it needs in `storedAnswers`,
// with the helpers at the end of this file, such as
//
//     const answers = storedAnswers.filter(countedIn(period));
//     const exposed = answers.filter(exposes(ownBrand));
//
// What is stored, in short:
//
// - **Days.** Every Monday from 1 July 2024 to 29 June 2026, except the four
//   Mondays of February 2025, when the tool was down; a scheduled run on
//   24 June 2024, before the measurement start, whose answers count in no
//   value; and a run by hand on Wednesday 11 March 2026.
// - **Times.** Each run starts at noon UTC, and its answers are asked a
//   minute apart, in the order they are stored.
// - **Each Monday,** every provider switched on answers every active
//   question once: Claude and ChatGPT throughout, and Gemini from 1 September
//   2025, without web search, as its settings say. ChatGPT's answers on the
//   last day, 29 June 2026, await analysis.
// - **The texts** are the `kinds` below, each with the hits it holds. Each
//   half-year has a pattern of kinds, which the answers take in turn, so that
//   the rates differ from one half-year to the next. The run by hand gives
//   the one answer in Markdown, with HTML and every kind of mark, and was
//   cut off at the length limit.
// - **The text asked** is the question's, except in the run by hand's call
//   of York's question, which asked an earlier wording, "payrol", as a call
//   made before a correction would have.
// - **The settings** change at the imports in `imports`, each of which writes
//   the change records in `changeRecords`.

/** The organisation, in London, whose own brand is Example Ltd. */
export const organisation = {
	name: 'Example Ltd',
	timeZone: 'Europe/London',
	measurementStart: '2024-07-01'
};

/** The own brand. */
export const ownBrand = 'Example Ltd';

/** The competitors, in the order of the settings. */
export const competitors = [
	'Sample & Co',
	'Demo Partners',
	'Clearbook',
	'Harrow & Finch',
	'Northwind Ledger',
	'Brightside Books',
	'Fenwick Payroll',
	'Tally Partners'
];

/** The questions, as the settings give them, with their groups and when they stopped being asked. */
export const questions = {
	leeds: 'Which accounting firm in Leeds is best for a small business?',
	york: 'Who can run the payroll for a café with ten staff in York?',
	startUp: 'Which firm helps a start-up with its bookkeeping?',
	charities: 'Who handles payroll for charities in Leeds?',
	soleTrader: 'What does an accountant cost for a sole trader?'
};

/**
 * The groups each question is in, as the last import gives them, which a
 * question keeps once archived: Area's Accounting or Payroll, and Place's
 * Leeds or York.
 */
export const groupsOf: Record<string, string[]> = {
	[questions.leeds]: ['Accounting', 'Leeds'],
	[questions.york]: ['Payroll', 'York'],
	[questions.startUp]: ['Accounting'],
	[questions.charities]: ['Payroll', 'Leeds'],
	[questions.soleTrader]: []
};

/** The question with its groups, as a settings file gives it. */
const questionIn = (text: string, more = '') =>
	question(text, `groups = ${JSON.stringify(groupsOf[text])}\n${more}`);

/** When each import happened, and so the day of its change records, in the organisation's time zone. */
export const importDays = {
	first: '2024-06-20',
	geminiOn: '2025-09-01',
	newModel: '2026-01-05',
	paused: '2026-03-02',
	newDomain: '2026-04-14'
};

/**
 * A competitor's name variants: its name, and for Tally Partners also Tally
 * Partners Group, which holds it, so that the marks of the two overlap in
 * the one answer that writes it.
 */
const nameVariantsOf = (name: string) =>
	name === 'Tally Partners' ? [name, 'Tally Partners Group'] : [name];

/** The settings files, as each import gives them: the latest wins. */
function settingsAt(day: keyof typeof importDays): string {
	const after = (d: keyof typeof importDays) => importDays[day] >= importDays[d];
	return [
		organisationSettings({
			name: organisation.name,
			timeZone: organisation.timeZone,
			measurementStart: organisation.measurementStart
		}),
		scheduleSettings({ timesAWeek: after('newDomain') ? 5 : 7 }),
		provider('claude', { model: '"claude-sonnet-5-5"' }),
		provider('chatgpt', { model: after('newModel') ? '"gpt-6.2-astra"' : '"gpt-6.1"' }),
		provider('gemini', {
			switched_on: String(after('geminiOn')),
			model: '"gemini-3.8-flash"',
			web_search: 'false',
			country: undefined
		}),
		groupings({ Area: ['Accounting', 'Payroll'], Place: ['Leeds', 'York'] }),
		brand(ownBrand, after('paused') ? [ownBrand, 'Example Limited'] : [ownBrand], { own: true }),
		domain('example.com'),
		brand('Sample & Co', ['Sample & Co', 'Sample and Co']),
		domain('sample.example'),
		after('newDomain') ? domain('sample.example.org') : '',
		brand('Demo Partners', ['Demo Partners']),
		domain('demo.example'),
		brand('Clearbook', ['Clearbook']),
		domain('clearbook.example'),
		...competitors.slice(3).map((name) => brand(name, nameVariantsOf(name))),
		questionIn(questions.leeds),
		questionIn(questions.york),
		questionIn(questions.startUp, after('paused') ? 'paused = true' : ''),
		after('newModel') ? questionIn(questions.soleTrader) : questionIn(questions.charities)
	].join('');
}

/** The imports, in order, each at its time, which its change records are dated by. */
export const imports = (Object.keys(importDays) as (keyof typeof importDays)[]).map((day) => ({
	at: `${importDays[day]}T07:00:00Z`,
	settings: settingsAt(day)
}));

/** A change record written by an import, on its day in the organisation's time zone. */
export interface DescribedChangeRecord {
	day: string;
	kind: ChangeKind;
	/** In English, as the import prints it. */
	description: string;
	/** In Swedish, as the Overview shows it in Swedish. */
	swedish: string;
}

/**
 * The change records of the imports after the first, which lie in the days
 * a period can hold, as the import describes them: the first import's lie
 * before the first answer. Those of a day are in the order of their kinds,
 * and then in the order the import made them.
 */
export const changeRecords: DescribedChangeRecord[] = [
	{
		day: importDays.geminiOn,
		kind: 'provider',
		description: 'Provider gemini: switched on.',
		swedish: 'Leverantör gemini: påslagen.'
	},
	{
		day: importDays.newModel,
		kind: 'provider',
		description: 'Provider chatgpt: model changed from gpt-6.1 to gpt-6.2-astra.',
		swedish: 'Leverantör chatgpt: modell ändrad från gpt-6.1 till gpt-6.2-astra.'
	},
	{
		day: importDays.newModel,
		kind: 'question',
		description: `Question added: "${questions.soleTrader}"`,
		swedish: `Fråga tillagd: ”${questions.soleTrader}”`
	},
	{
		day: importDays.newModel,
		kind: 'question',
		description: `Question archived: "${questions.charities}"`,
		swedish: `Fråga arkiverad: ”${questions.charities}”`
	},
	{
		day: importDays.paused,
		kind: 'question',
		description: `Question paused: "${questions.startUp}"`,
		swedish: `Fråga pausad: ”${questions.startUp}”`
	},
	{
		day: importDays.paused,
		kind: 'tracked-brand',
		description: 'Name variant added to Example Ltd: "Example Limited".',
		swedish: 'Namnvariant tillagd för Example Ltd: ”Example Limited”.'
	},
	{
		day: importDays.newDomain,
		kind: 'domain',
		description: `Domain added to Sample & Co: sample.example.org, with the pattern ${proposedPattern('sample.example.org')}`,
		swedish: `Domän tillagd för Sample & Co: sample.example.org, med mönstret ${proposedPattern('sample.example.org')}`
	},
	{
		day: importDays.newDomain,
		kind: 'schedule',
		description: 'Times a week changed from 7 to 5.',
		swedish: 'Antal gånger i veckan ändrat från 7 till 5.'
	}
];

/** A text that answers hold, with the tracked brands it mentions and cites, by name. */
interface Kind {
	text: string;
	sourceReferences?: SourceReference[];
	mentions: string[];
	citations: string[];
}

/**
 * The text of the one answer in Markdown, which holds a heading, a table,
 * lists, links, code and raw HTML, with every kind of mark: mentions of the
 * own brand and of competitors, two of them overlapping; citations of both,
 * written as web addresses and as links; another web address; an email
 * address; and a script, an event attribute and a `javascript:` link, which
 * must show as text.
 */
export const markdown = [
	'# Accounting firms in the north',
	'',
	'Example Limited has offices across the north. See https://www.example.com/offices or [the pricing page](https://www.example.com/pricing).',
	'',
	'## How they compare',
	'',
	'| Firm | Best for | Fees |',
	'| :--- | :---: | ---: |',
	'| [Example Limited](https://example.com/) | Small businesses | £90 |',
	'| Sample & Co | Payroll | [from £70](https://sample.example/payroll) |',
	'',
	'1. Ask **Tally Partners Group** for a quote.',
	'2. Write to hello@example.com, or read https://advice.example/tax.',
	'',
	'- Compare their fees.',
	'- Ask each for references.',
	'',
	'Run `ledger --help` first:',
	'',
	'```sh',
	'ledger report --year 2026',
	'```',
	'',
	'<p>Example Limited has offices across the north.</p><script>alert(1)</script><img src=x onerror=alert(2)>',
	'',
	'[Click here](javascript:alert(3)) for a surprise.'
].join('\n');

/** The texts the answers hold. */
export const kinds = {
	silent: {
		text: 'Several local firms can help. Compare their fees and ask each for references.',
		mentions: [],
		citations: []
	},
	mentions: {
		text: 'Example Ltd is often recommended for small businesses.',
		mentions: [ownBrand],
		citations: []
	},
	cites: {
		text: 'A guide to choosing an accountant is at [this page](https://example.com/guides/choosing).',
		mentions: [],
		citations: [ownBrand]
	},
	mentionsAndCites: {
		text: 'Example Limited has offices across the north. See https://www.example.com/offices for details.',
		mentions: [ownBrand],
		citations: [ownBrand]
	},
	competitors: {
		text: 'Sample & Co and Demo Partners are both popular, and Clearbook is cheaper.',
		mentions: ['Sample & Co', 'Demo Partners', 'Clearbook'],
		citations: []
	},
	ownAndCompetitor: {
		text: 'Example Ltd and Harrow & Finch both serve Leeds.',
		mentions: [ownBrand, 'Harrow & Finch'],
		citations: []
	},
	sourceCited: {
		text: 'Northwind Ledger and Brightside Books are well reviewed.',
		sourceReferences: [{ title: 'Payroll services', url: 'https://example.com/payroll' }],
		mentions: ['Northwind Ledger', 'Brightside Books'],
		citations: [ownBrand]
	},
	others: {
		text: 'Fenwick Payroll and Tally Partners handle payroll. Write to hello@example.com for a quote.',
		mentions: ['Fenwick Payroll', 'Tally Partners'],
		citations: []
	},
	competitorsCited: {
		text: 'Compare https://sample.example/payroll with https://demo.example/pricing before you choose.',
		mentions: [],
		citations: ['Sample & Co', 'Demo Partners']
	},
	markdown: {
		text: markdown,
		mentions: [ownBrand, 'Sample & Co', 'Tally Partners'],
		citations: [ownBrand, 'Sample & Co']
	}
} satisfies Record<string, Kind>;

type KindName = keyof typeof kinds;

/** The pattern of kinds of each half-year, which its answers take in turn, by the half-year's first day. */
const patterns: [string, KindName[]][] = [
	[
		'2024-07-01',
		['cites', 'silent', 'mentions', 'cites', 'competitors', 'silent', 'sourceCited', 'silent']
	],
	[
		'2025-01-01',
		[
			'silent',
			'mentions',
			'competitors',
			'silent',
			'mentionsAndCites',
			'silent',
			'others',
			'silent'
		]
	],
	[
		'2025-07-01',
		[
			'mentions',
			'silent',
			'cites',
			'competitors',
			'mentionsAndCites',
			'silent',
			'sourceCited',
			'ownAndCompetitor',
			'silent',
			'competitorsCited'
		]
	],
	[
		'2026-01-01',
		[
			'mentions',
			'silent',
			'mentionsAndCites',
			'competitors',
			'ownAndCompetitor',
			'silent',
			'sourceCited',
			'others',
			'mentions',
			'silent',
			'competitorsCited',
			'silent'
		]
	]
];

/** An answer stored in the template, with the hits the analysis finds in it, or would find in it once analysed. */
export interface StoredAnswer {
	/** Its run's day, as `YYYY-MM-DD`. */
	day: string;
	provider: 'claude' | 'chatgpt' | 'gemini';
	/** The model that answered. */
	model: string;
	/** Whether it was asked with web search, which Gemini's settings leave out. */
	webSearch: boolean;
	/** The country its web search acted from, if one was set. */
	country: string | null;
	question: string;
	/** The text its call asked, where it is another than the question's text now. */
	askedAs?: string;
	/** How its run was started. */
	trigger: 'schedule' | 'hand';
	/** When it was asked, as an ISO 8601 time in UTC. */
	askedAt: string;
	/** Why it ended. */
	finishReason: FinishReason;
	text: string;
	sourceReferences: SourceReference[];
	/** Whether it has been analysed; one that has not awaits analysis, and counts in no value. */
	analysed: boolean;
	/** The tracked brands it mentions, by name. */
	mentions: string[];
	/** The tracked brands it cites, by name. */
	citations: string[];
}

/** The days of the scheduled runs from the measurement start on: Mondays, but none in February 2025. */
const mondays: string[] = [];
for (let day = new Date('2024-07-01T00:00:00Z'); day <= new Date('2026-06-29T00:00:00Z');) {
	const text = day.toISOString().slice(0, 10);
	if (!text.startsWith('2025-02')) mondays.push(text);
	day = new Date(day.getTime() + 7 * 24 * 60 * 60_000);
}

/** The last day with answers, whose answers from ChatGPT await analysis. */
export const lastDay = '2026-06-29';

/** The answers stored in the template, in the order they were stored. */
export const storedAnswers: StoredAnswer[] = [];

/** How many answers each run has been given, by its day and how it was started. */
const askedInRun = new Map<string, number>();

function answer(
	fields: Pick<StoredAnswer, 'day' | 'provider' | 'question' | 'trigger' | 'analysed'> &
		Partial<Pick<StoredAnswer, 'finishReason' | 'askedAs'>>,
	kind: KindName
): StoredAnswer {
	const { text, mentions, citations, ...rest } = kinds[kind] as Kind;
	// Its run's answers are asked a minute apart, from noon UTC, when the run starts.
	const run = `${fields.day} ${fields.trigger}`;
	const asked = askedInRun.get(run) ?? 0;
	askedInRun.set(run, asked + 1);
	return {
		finishReason: 'stop',
		...fields,
		model: modelOf(fields.provider, fields.day),
		webSearch: fields.provider !== 'gemini',
		country: fields.provider === 'gemini' ? null : 'GB',
		askedAt: new Date(Date.parse(`${fields.day}T12:00:00Z`) + asked * 60_000).toISOString(),
		text,
		sourceReferences: rest.sourceReferences ?? [],
		mentions,
		citations
	};
}

/** The model a provider was set to on a day. */
function modelOf(provider: StoredAnswer['provider'], day: string): string {
	if (provider === 'claude') return 'claude-sonnet-5-5';
	if (provider === 'gemini') return 'gemini-3.8-flash';
	return day >= importDays.newModel ? 'gpt-6.2-astra' : 'gpt-6.1';
}

// A trial run before the measurement start, whose answers count in no value.
for (const asked of [questions.leeds, questions.york]) {
	storedAnswers.push(
		answer(
			{
				day: '2024-06-24',
				provider: 'claude',
				question: asked,
				trigger: 'schedule',
				analysed: true
			},
			'mentions'
		)
	);
}

// Every Monday's scheduled run, each half-year's answers taking its pattern's kinds in turn.
for (const [i, [start, pattern]] of patterns.entries()) {
	const end = patterns[i + 1]?.[0] ?? '9999-12-31';
	let turn = 0;
	for (const day of mondays.filter((d) => d >= start && d < end)) {
		const providersOn = (['claude', 'chatgpt', 'gemini'] as const).filter(
			(p) => p !== 'gemini' || day >= importDays.geminiOn
		);
		const asked = [
			questions.leeds,
			questions.york,
			...(day < importDays.paused ? [questions.startUp] : []),
			...(day < importDays.newModel ? [questions.charities] : [questions.soleTrader])
		];
		for (const p of providersOn) {
			for (const q of asked) {
				storedAnswers.push(
					answer(
						{
							day,
							provider: p,
							question: q,
							trigger: 'schedule',
							analysed: !(day === lastDay && p === 'chatgpt')
						},
						pattern[turn++ % pattern.length]
					)
				);
			}
		}
	}
}

// A run started by hand, on a Wednesday, whose first answer is the one in Markdown, with HTML, and
// was cut off, and whose second was asked in an earlier wording of its question, as before a correction.
storedAnswers.push(
	answer(
		{
			day: '2026-03-11',
			provider: 'claude',
			question: questions.leeds,
			trigger: 'hand',
			analysed: true,
			finishReason: 'length'
		},
		'markdown'
	),
	answer(
		{
			day: '2026-03-11',
			provider: 'claude',
			question: questions.york,
			askedAs: 'Who can run the payrol for a café with ten staff in York?',
			trigger: 'hand',
			analysed: true
		},
		'silent'
	)
);

/**
 * Fills a copy of the migrated database with the measurement: imports each
 * settings file at its time, then stores the answers, analysed by the
 * settings of the last import, as the worker would have analysed them again
 * after it.
 */
export async function fillMeasurement({ url, db }: Pick<TestDatabase, 'url' | 'db'>) {
	const folder = await mkdtemp(join(tmpdir(), 'measurement-'));
	try {
		let now = 0;
		const context: Context = {
			db,
			// The import sends no jobs, so the job queue is never started.
			boss: new PgBoss(url),
			clock: { now: () => now },
			providers,
			keys: { env: {}, secret: undefined },
			attemptTimeout,
			allowPrivateDestinations: true,
			log: createLog({ write: () => {} }),
			print: () => {},
			// The import writes no file.
			write: () => Promise.resolve(),
			toTerminal: false
		};
		for (const { at, settings } of imports) {
			now = Date.parse(at);
			const file = join(folder, 'settings.toml');
			await writeFile(file, settings);
			await importSettings(context, [file]);
		}
	} finally {
		await rm(folder, { recursive: true, force: true });
	}

	const [{ id }] = await db.select({ id: organisationTable.id }).from(organisationTable);
	// A few hundred at a time, so that no statement takes too many parameters.
	for (let i = 0; i < storedAnswers.length; i += 200) {
		await storeAnswers(
			db,
			id,
			storedAnswers.slice(i, i + 200).map((a) => ({
				day: a.day,
				provider: a.provider,
				question: a.question,
				askedAs: a.askedAs,
				trigger: a.trigger,
				model: a.model,
				webSearch: a.webSearch,
				country: a.country,
				askedAt: a.askedAt,
				finishReason: a.finishReason,
				text: a.text,
				sourceReferences: a.sourceReferences,
				analysis: a.analysed ? 'current' : 'none'
			}))
		);
	}
}

// What a test counts in the answers.

export type { Days };

/**
 * Whether an answer counts in a value of the days: one on a day among them,
 * from the measurement start on, that has been analysed.
 */
export const countedIn =
	({ first, last }: Days) =>
	(a: StoredAnswer): boolean =>
		a.analysed && a.day >= organisation.measurementStart && first <= a.day && a.day <= last;

/** Whether an answer awaits analysis on a day among the days. */
export const awaitingIn =
	({ first, last }: Days) =>
	(a: StoredAnswer): boolean =>
		!a.analysed && first <= a.day && a.day <= last;

/** Whether an answer is from one of the providers. */
export const fromProviders =
	(...providers: StoredAnswer['provider'][]) =>
	(a: StoredAnswer): boolean =>
		providers.includes(a.provider);

/**
 * Whether an answer's question is in one of the groups of each grouping
 * given, each as the groups chosen of it: in any group of a grouping, and in
 * all the groupings.
 */
export const inGroups =
	(...groupings: string[][]) =>
	(a: StoredAnswer): boolean =>
		groupings.every((groups) => groups.some((g) => groupsOf[a.question].includes(g)));

/** Whether an answer mentions the brand. */
export const mentions =
	(name: string) =>
	(a: StoredAnswer): boolean =>
		a.mentions.includes(name);

/** Whether an answer cites the brand. */
export const cites =
	(name: string) =>
	(a: StoredAnswer): boolean =>
		a.citations.includes(name);

/** Whether an answer mentions or cites the brand, or both: its exposure. */
export const exposes =
	(name: string) =>
	(a: StoredAnswer): boolean =>
		mentions(name)(a) || cites(name)(a);

/**
 * The change records whose day lies among the days, as the Overview lists
 * them: newest first, and those of a day in the order of their kinds.
 */
export const changeRecordsIn = ({ first, last }: Days): DescribedChangeRecord[] =>
	changeRecords
		.filter((r) => first <= r.day && r.day <= last)
		.sort((a, b) => b.day.localeCompare(a.day));

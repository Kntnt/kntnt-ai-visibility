import { and, eq, inArray } from 'drizzle-orm';
import { rulesVersion, type SourceReference } from '#lib/analysis/index.ts';
import type { FinishReason } from '#lib/server/db/collection.schema.ts';
import type { Database } from '#lib/server/db/index.ts';
import { analysisRecord, answer, call, question, run } from '#lib/server/db/schema.ts';
import { analyseAnswers, readAnalysisSettings } from '#lib/server/hits.ts';
import { charactersInACell, memoryForAFile, memoryTaken } from '#lib/server/writers/excel.ts';

// Answers stored as the collection stores them, in real runs and calls, and
// analysed by the real analysis, on the days, from the providers and to the
// questions a test chooses: for the metrics' tests, and for the browser
// tests' templates.

/** A call, as a test chooses it. */
export interface CallOptions {
	/** The day of its run, as `YYYY-MM-DD`, in the organisation's time zone. */
	day: string;
	/** The provider asked; claude unless given. */
	provider?: string;
	/** The question's text; by default the first of the organisation's questions, in the order of their texts. */
	question?: string;
	/**
	 * The text the call asked, where it is another than the question's text
	 * now, as for a call made before a correction; the question's text unless given.
	 */
	askedAs?: string;
	/** How its run started; by the schedule unless given. */
	trigger?: 'schedule' | 'hand';
}

/** An answer, as a test chooses it. */
export interface AnswerOptions extends CallOptions {
	/** `Nobody.` unless given. */
	text?: string;
	/** None unless given. */
	sourceReferences?: SourceReference[];
	/** `stop` unless given. */
	finishReason?: FinishReason;
	/** The model asked for, which answered unless another is given; `<provider>-model` unless given. */
	model?: string;
	/** The model that answered, where it is another than the model asked for. */
	modelThatAnswered?: string;
	/** Whether it was asked with web search; with it unless given. */
	webSearch?: boolean;
	/** The country its web search acted from; GB unless given, and null for none. */
	country?: string | null;
	/** When it was asked, such as `2027-01-11T06:05:00Z`; by default when its run started, at noon UTC on its day. */
	askedAt?: string;
	/** When the provider answered, such as `2027-01-11T00:20:00+01:00`; by default a minute after it was asked. */
	answeredAt?: string;
	/**
	 * Its analysis: current unless given; none, as an answer just stored has;
	 * or outdated, made by an older version of the rules.
	 */
	analysis?: 'current' | 'none' | 'outdated';
}

/**
 * Stores the answers of the organisation, each in a call of its own, in the
 * run of its day: the day's scheduled run, or for an answer said to be from a
 * run by hand, a run by hand of its own day. Then it analyses them by the
 * organisation's settings, unless they are said to await analysis.
 */
export async function storeAnswers(
	db: Database,
	organisationId: string,
	answers: AnswerOptions[]
): Promise<void> {
	const callIds = await storeCalls(db, organisationId, answers, 'done');
	if (callIds.length === 0) return;
	const stored = await db
		.insert(answer)
		.values(
			answers.map((a, i) => {
				const provider = a.provider ?? 'claude';
				const model = a.model ?? `${provider}-model`;
				const askedAt = a.askedAt ? new Date(a.askedAt) : startOf(a.day);
				return {
					callId: callIds[i],
					modelAskedFor: model,
					modelThatAnswered: a.modelThatAnswered ?? model,
					effort: 'medium',
					webSearch: a.webSearch ?? true,
					country: a.country === undefined ? 'GB' : a.country,
					longestAnswer: 16000,
					askedAt,
					answeredAt: a.answeredAt ? new Date(a.answeredAt) : new Date(askedAt.getTime() + 60_000),
					text: a.text ?? 'Nobody.',
					sourceReferences: a.sourceReferences ?? [],
					finishReason: a.finishReason ?? 'stop',
					rawFinishReason: null,
					inputTokens: 10,
					outputTokens: 100,
					searches: 0,
					rawResponses: []
				};
			})
		)
		.returning({ id: answer.id, text: answer.text, sourceReferences: answer.sourceReferences });

	const analysed = stored.filter((_, i) => (answers[i].analysis ?? 'current') !== 'none');
	await db.transaction(async (tx) =>
		analyseAnswers(tx, analysed, await readAnalysisSettings(tx, organisationId))
	);
	const outdated = stored.filter((_, i) => answers[i].analysis === 'outdated');
	if (outdated.length > 0) {
		await db
			.update(analysisRecord)
			.set({ rulesVersion: rulesVersion - 1 })
			.where(
				inArray(
					analysisRecord.answerId,
					outdated.map((a) => a.id)
				)
			);
	}
}

/**
 * Stores answers of the organisation on the day, to its first question,
 * each with a text, a source reference and a text asked as long as an Excel
 * cell holds, so many that a file of them in Excel would take more of the
 * server's memory than the Excel writer allows, as its estimate says.
 */
export async function storeAnswersTooLargeForExcel(
	db: Database,
	organisationId: string,
	day: string
): Promise<void> {
	const long = (start: string) => start + 'x'.repeat(charactersInACell - start.length);
	const answers = Math.ceil(memoryForAFile / (3 * charactersInACell * memoryTaken.character)) + 1;
	// A hundred at a time, so that no statement takes too much text.
	for (let stored = 0; stored < answers; stored += 100) {
		await storeAnswers(
			db,
			organisationId,
			Array.from({ length: Math.min(100, answers - stored) }, () => ({
				day,
				askedAs: long('Which firm is best? '),
				text: long('Nobody. '),
				sourceReferences: [{ title: 'Nowhere', url: long('https://nowhere.test/') }]
			}))
		);
	}
}

/** Stores calls of the organisation that failed, and so gave no answer, in the runs of their days. */
export async function storeFailedCalls(
	db: Database,
	organisationId: string,
	calls: CallOptions[]
): Promise<void> {
	await storeCalls(db, organisationId, calls, 'failed');
}

/** Stores the calls, each in the run of its day, and gives their ids in the same order. */
async function storeCalls(
	db: Database,
	organisationId: string,
	calls: CallOptions[],
	status: 'done' | 'failed'
): Promise<string[]> {
	const questions = await db
		.select({ id: question.id, text: question.text })
		.from(question)
		.where(eq(question.organisationId, organisationId))
		.orderBy(question.text);
	const runs = new Map<string, string>();
	const values = [];
	for (const c of calls) {
		const trigger = c.trigger ?? 'schedule';
		const key = `${c.day} ${trigger}`;
		if (!runs.has(key)) runs.set(key, await runOf(db, organisationId, c.day, trigger));
		const asked =
			c.question === undefined ? questions[0] : questions.find((q) => q.text === c.question);
		if (!asked) throw new Error(`There is no question "${c.question}".`);
		values.push({
			runId: runs.get(key)!,
			questionId: asked.id,
			questionText: c.askedAs ?? asked.text,
			provider: c.provider ?? 'claude',
			status,
			attempts: 1,
			lastError: status === 'failed' ? 'Overloaded.' : null,
			inputTokens: 10,
			outputTokens: 100,
			searches: 0
		});
	}
	if (values.length === 0) return [];
	const stored = await db.insert(call).values(values).returning({ id: call.id });
	return stored.map((c) => c.id);
}

/** The day's scheduled run, or a new run by hand on the day. */
async function runOf(
	db: Database,
	organisationId: string,
	day: string,
	trigger: 'schedule' | 'hand'
): Promise<string> {
	if (trigger === 'schedule') {
		const [scheduled] = await db
			.select({ id: run.id })
			.from(run)
			.where(
				and(eq(run.organisationId, organisationId), eq(run.day, day), eq(run.trigger, trigger))
			);
		if (scheduled) return scheduled.id;
	}
	const [started] = await db
		.insert(run)
		.values({ organisationId, day, trigger, startedAt: startOf(day), status: 'complete' })
		.returning({ id: run.id });
	return started.id;
}

/** When a run of the day starts: at noon UTC, which is on the same day in nearly every time zone. */
function startOf(day: string): Date {
	return new Date(`${day}T12:00:00Z`);
}

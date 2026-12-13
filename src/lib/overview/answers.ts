import type { AnswerText } from '#lib/server/answer-text.ts';
import type { AnswerBehind, Figure, Metric, Row } from '#lib/server/metrics.ts';
import type { OverviewQuery } from './address.ts';

// The answers behind a figure of the Overview's, which its side sheet asks
// the page's action `answers` for, a page at a time, in a form: the figure,
// its row, if it is in one, and the page. The Overview's address gives the
// period and the filters, as it gives them to the figures.

/** How many answers a page holds: the Overview asks the metrics module for them, and the side sheet shows them, a page at a time. */
export const answersPerPage = 25;

/** A page of the answers behind a figure, as the side sheet gets them, with their number, which is the figure. */
export interface AnswersShown {
	count: number;
	answers: AnswerShown[];
}

/**
 * An answer as the side sheet shows it: its text rendered on the server,
 * formatted and raw, with its hits marked, and its provider's name, its
 * adapter's.
 */
export type AnswerShown = Omit<AnswerBehind, 'text' | 'positions'> & {
	text: AnswerText;
	providerName: string;
};

/** A figure whose answers are asked for, with the row of a breakdown that it is in, if any. */
export interface FigureAsked {
	figure: Figure;
	row?: Row;
}

/** A figure whose answers the side sheet shows: what it asks for, and what its header says. */
export interface OpenedFigure extends FigureAsked {
	/** The metric whose figure it is, or whose basis it is. */
	metric: Metric;
	/** The tracked brand's name. */
	brand: string;
	/** The figure, which the number of its answers is. */
	count: number;
	/** What picked the answers besides the figure: the row, the period and the filters that are on. */
	pills: string[];
	/** What opened the sheet, which gets the focus back when it closes. */
	opener: HTMLElement;
}

/**
 * The address of the action that gives the answers behind the Overview's
 * figures, for the period and the filters that the query string chooses.
 */
export function answersAction(query: OverviewQuery): string {
	return `/${query === '' ? '?' : `${query}&`}/answers`;
}

/** The form that asks for a page of the answers behind a figure, counting from 1. */
export function answersForm({ figure, row }: FigureAsked, page: number): FormData {
	const form = new FormData();
	if (figure === 'basis') {
		form.set('figure', 'basis');
	} else {
		form.set('figure', figure.metric);
		form.set('brand', figure.trackedBrandId);
	}
	if (row !== undefined) {
		if ('question' in row) form.set('question', row.question);
		else if ('provider' in row) form.set('provider', row.provider);
		else {
			form.set('grouping', row.grouping);
			if (row.group !== null) form.set('group', row.group);
		}
	}
	form.set('page', String(page));
	return form;
}

const metrics: readonly string[] = ['exposure', 'mention', 'citation'] satisfies Metric[];

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The figure, row and page that a form of `answersForm` asks for; undefined
 * for a form that is not one, such as one whose ids are no ids.
 */
export function readAnswersForm(form: FormData): (FigureAsked & { page: number }) | undefined {
	const text = (name: string) => {
		const value = form.get(name);
		return typeof value === 'string' ? value : undefined;
	};
	const [metric, brand, page] = [text('figure'), text('brand'), text('page')];
	if (page === undefined || !/^[1-9]\d{0,5}$/.test(page)) return undefined;

	let figure: Figure;
	if (metric === 'basis') figure = 'basis';
	else if (metric !== undefined && metrics.includes(metric) && brand && uuid.test(brand)) {
		figure = { metric: metric as Metric, trackedBrandId: brand };
	} else return undefined;

	const [question, provider, grouping, group] = ['question', 'provider', 'grouping', 'group'].map(
		text
	);
	const rows = [question, provider, grouping].filter((r) => r !== undefined).length;
	if (rows > 1 || (group !== undefined && grouping === undefined)) return undefined;
	let row: Row | undefined;
	if (question !== undefined) {
		if (!uuid.test(question)) return undefined;
		row = { question };
	} else if (provider !== undefined) row = { provider };
	else if (grouping !== undefined) row = { grouping, group: group ?? null };

	return { figure, row, page: Number(page) };
}

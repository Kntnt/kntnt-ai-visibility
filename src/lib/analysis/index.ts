// The analysis: finds the hits in an answer by text matching. It is pure, with
// no database and no clock, so that the worker and the app use the same rules.
import type { SourceReference } from '#lib/server/db/collection.schema.ts';
import { findMentions } from './mentions.ts';
import { prepare } from './prepared-text.ts';

/**
 * The version of the rules for a hit. It is raised with every change to what
 * the analysis finds, so that the worker knows which answers to analyse again.
 */
export const rulesVersion = 2;

/** What the analysis looks in: an answer's text and source references. */
export interface AnalysedAnswer {
	text: string;
	sourceReferences: SourceReference[];
}

/** What the analysis looks for: the organisation's settings for hits. */
export interface AnalysisSettings {
	trackedCompanies: TrackedCompany[];
	/** The letters that may follow a name variant, such as the genitive s. */
	endings: string[];
}

export interface TrackedCompany {
	id: string;
	nameVariants: string[];
	/** The own company's domains; a competitor has none. */
	domains: Domain[];
}

export interface Domain {
	id: string;
	/** The regular expression that decides which addresses are citations. */
	pattern: string;
}

/** What the analysis finds in an answer. */
export interface Analysis {
	/** One per tracked company and name variant found, in the order the settings give them. */
	mentions: Mention[];
}

/** A tracked company named in an answer's text in one of its name variants. */
export interface Mention {
	trackedCompanyId: string;
	nameVariant: string;
	/** Where it occurs, each time it does, in the order of the text. */
	positions: Position[];
}

/**
 * A stretch of the text as stored, in UTF-16 code units, as JavaScript counts
 * them: `text.slice(start, end)` is what was found.
 */
export interface Position {
	start: number;
	end: number;
}

/** Finds the hits in an answer, by the rules of `rulesVersion`. */
export function analyse(answer: AnalysedAnswer, settings: AnalysisSettings): Analysis {
	return {
		mentions: findMentions(prepare(answer.text), settings.trackedCompanies, settings.endings)
	};
}

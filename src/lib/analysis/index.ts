// The analysis: finds the hits in an answer by text matching. It is pure, with
// no database and no clock, so that the worker and the app use the same rules.
import { findCitations } from './citations.ts';
import { findMentions, nameVariantMatcher } from './mentions.ts';
import { prepare } from './prepared-text.ts';
import { findWebAddresses } from './web-addresses.ts';

/**
 * The version of the rules for a hit. It is raised with every change to what
 * the analysis finds, so that the worker knows which answers to analyse again.
 */
export const rulesVersion = 6;

/** What the analysis looks in: an answer's text and source references. */
export interface AnalysedAnswer {
	text: string;
	sourceReferences: SourceReference[];
}

/** A link that a provider gives with an answer as one of its sources. */
export interface SourceReference {
	/** The title the provider gave, if it gave one. */
	title: string | null;
	url: string;
	/**
	 * Set for a link that is the provider's own redirect, which may stop working:
	 * whether it could be followed when the call was made, and if so, the
	 * address it led to.
	 */
	redirect?: { followed: true; finalUrl: string } | { followed: false };
}

/** What the analysis looks for: the organisation's settings for hits. */
export interface AnalysisSettings {
	trackedBrands: TrackedBrand[];
	/** The letters that may follow a name variant, such as the genitive s. */
	endings: string[];
}

export interface TrackedBrand {
	id: string;
	nameVariants: string[];
	/** Its domains, whichever brand it is. A domain may be another brand's too. */
	domains: Domain[];
}

export interface Domain {
	id: string;
	/** The regular expression that decides which addresses are citations. */
	pattern: string;
}

/** What the analysis finds in an answer. */
export interface Analysis {
	/** One per tracked brand and name variant found, in the order the settings give them. */
	mentions: Mention[];
	/**
	 * One per domain and address cited, in the order the settings give the
	 * domains, and then in the order of the text and of the source references.
	 */
	citations: Citation[];
	/** Where each web address in the text is, in the order of the text. */
	webAddresses: Position[];
	/**
	 * Where each email address in the text is, in the order of the text, those
	 * in `mailto:` link targets among them. An email address is neither a
	 * mention nor a citation: they are given only for marking.
	 */
	emailAddresses: Position[];
}

/** A tracked brand named in an answer's text in one of its name variants. */
export interface Mention {
	trackedBrandId: string;
	nameVariant: string;
	/** Where it occurs, each time it does, in the order of the text. */
	positions: Position[];
}

/**
 * An address in an answer that points to one of a tracked brand's domains. An
 * address that points to the domains of two brands is a citation of each.
 */
export interface Citation {
	/** The tracked brand whose domain the address points to. */
	trackedBrandId: string;
	domainId: string;
	/**
	 * The address: a web address in the text, with `https://` put before one
	 * written with no scheme, or a source reference's, a followed redirect's
	 * being the address it led to.
	 */
	address: string;
	/** Where the address is written in the text, each time it is; none if it is only a source reference. */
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
	const text = prepare(answer.text);
	const { trackedBrands, endings } = settings;
	// A domain name written on its own that is a name variant, such as Booking.com,
	// is left to the search for mentions, also in a link's text.
	const isName = nameVariantMatcher(trackedBrands, endings);
	const { masked, webAddresses, emailAddresses } = findWebAddresses(text.text, isName);
	/** Where a stretch of the prepared text is in the text as stored. */
	const stored = (w: { start: number; end: number }) => ({
		start: text.starts[w.start],
		end: text.ends[w.end - 1]
	});
	const inText = webAddresses.map((w) => ({ address: w.address, position: stored(w) }));
	return {
		mentions: findMentions({ ...text, text: masked }, trackedBrands, endings),
		citations: findCitations(inText, answer.sourceReferences, trackedBrands),
		webAddresses: inText.map((w) => w.position),
		emailAddresses: emailAddresses.map(stored)
	};
}

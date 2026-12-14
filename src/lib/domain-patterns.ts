// The simple mode of a domain's pattern, which Settings shows in place of the
// regular expression: three choices of which links to the domain count as
// citations, made into a pattern, and a pattern read back as one of them, or
// as a custom pattern where it is none. It is pure, so that the browser and
// the settings file make the same patterns. The box that tests a web address
// against a pattern uses the analysis's own matching, so that it agrees with
// what is counted.
import { findCitations, withScheme } from './analysis/citations.ts';

/** A domain alone, with no scheme and no path, such as `example.com`. */
export const domainName = /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]{2,}$/i;

/** A choice of the simple mode: which links to the domain count as citations. */
export type SimpleChoice =
	/** The whole domain and its subdomains. */
	| { choice: 'subdomains' }
	/** The domain only, with or without www. */
	| { choice: 'domain-only' }
	/**
	 * Only under a path of the domain, with or without www: the path itself
	 * and what is below it, or, where it ends with a slash, only what is below it.
	 */
	| { choice: 'path'; path: string };

/** A pattern as the simple mode shows it: as one of its choices, or as a custom pattern. */
export type SimpleMode = SimpleChoice | { choice: 'custom' };

/** What may come after the domain, or a path that does not end with a slash: the end, or a path, query or fragment. */
const end = '([/?#]|$)';
/** A port, which any choice allows. */
const port = '(:[0-9]+)?';

/** The pattern that counts the links to the domain that the choice says. */
export function patternFor(domain: string, choice: SimpleChoice): string {
	const name = escaped(domain);
	switch (choice.choice) {
		case 'subdomains':
			return `^https?://([a-z0-9-]+\\.)*${name}${port}${end}`;
		case 'domain-only':
			return `^https?://(www\\.)?${name}${port}${end}`;
		case 'path': {
			const path = pathOf(choice.path);
			return `^https?://(www\\.)?${name}${port}${escaped(path)}${path.endsWith('/') ? '' : end}`;
		}
	}
}

/**
 * The choice of the simple mode that makes the pattern, or custom where none
 * does, so that the simple mode never shows a choice that counts other links
 * than the pattern.
 */
export function choiceFor(domain: string, pattern: string): SimpleMode {
	const choices: SimpleChoice[] = [{ choice: 'subdomains' }, { choice: 'domain-only' }];
	const under = `^https?://(www\\.)?${escaped(domain)}${port}`;
	if (pattern.startsWith(under)) {
		const rest = pattern.slice(under.length);
		const path = unescaped(rest.endsWith(end) ? rest.slice(0, -end.length) : rest);
		choices.push({ choice: 'path', path });
	}
	return choices.find((choice) => patternFor(domain, choice) === pattern) ?? { choice: 'custom' };
}

/** A path as the pattern takes it: with no space around it, and starting with a slash. */
function pathOf(typed: string): string {
	const path = typed.trim();
	return path.startsWith('/') ? path : `/${path}`;
}

/** A text as a regular expression that matches it, and only it. */
function escaped(text: string): string {
	return text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
}

/** The text that a regular expression made by `escaped` matches. */
function unescaped(source: string): string {
	return source.replace(/\\(.)/g, '$1');
}

/** What the test box says of a web address: the address as it is tested, and whether it counts as a citation. */
export interface WebAddressTest {
	address: string;
	counts: boolean;
}

/**
 * Whether a web address counts as a citation of a domain with the pattern, as
 * the analysis counts one written in an answer's text; nothing where no
 * address is given, or where the pattern does not compile.
 */
export function testWebAddress(typed: string, pattern: string): WebAddressTest | undefined {
	const address = typed.trim();
	if (address === '') return undefined;
	const brand = { id: '', nameVariants: [], domains: [{ id: '', pattern }] };
	try {
		const cited = findCitations([{ address, position: { start: 0, end: 0 } }], [], [brand]);
		return { address: withScheme(address), counts: cited.length > 0 };
	} catch {
		return undefined;
	}
}

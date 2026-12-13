import { parse } from 'tldts';
// The word characters, by a short name for the regular expressions.
import { wordCharacters as word } from './characters.ts';

/** A web address found in a text, with where it is in that text. */
export interface FoundWebAddress {
	/** The address as the text writes it. */
	address: string;
	start: number;
	end: number;
}

/** What the search for web addresses finds in a text. */
export interface WebAddresses {
	/**
	 * The text with every web address, link target and email address masked,
	 * code unit by code unit, by a character that is neither a word character
	 * nor whitespace, so that positions in it are those in the text.
	 */
	masked: string;
	/** The web addresses, in the order of the text. */
	webAddresses: FoundWebAddress[];
	/**
	 * The email addresses, in the order of the text, those that `mailto:` link
	 * targets hold among them, which are no web addresses.
	 */
	emailAddresses: FoundWebAddress[];
}

/** What a masked code unit is replaced by: the object replacement character. */
const mask = '\uFFFC';

/** A label of a domain name: word characters, joined by hyphens. */
const label = String.raw`[${word}]+(?:-+[${word}]+)*`;

/**
 * The end of a domain name: what follows is no more of it, neither a word
 * character nor one after hyphens or a full stop.
 */
const endOfDomainName = String.raw`(?![${word}]|-+[${word}]|\.[${word}])`;

/**
 * A character that a web address written on its own may hold: anything but
 * whitespace, a masked character, quotes, and the marks that Markdown and
 * prose put around an address.
 */
const addressCharacter = String.raw`[^\s${mask}<>"'\x60|\[\]{}\p{Pi}\p{Pf}]`;

/**
 * A Markdown link or image: its text in brackets, one level of brackets
 * inside, such as an image's, then its target in parentheses, in angle
 * brackets or with one level of parentheses inside, and an optional title.
 */
const markdownLink = new RegExp(
	String.raw`\[(?<text>(?:[^\[\]]|\[[^\[\]]*\])*)\]` +
		String.raw`\(\s*(?<target><[^<>\n]*>|(?:[^\s()]|\([^\s()]*\))*)` +
		String.raw`(?:\s+(?:"[^"]*"|'[^']*'|\([^()]*\)))?\s*\)`,
	'dgu'
);

/** An angle-bracket link: an address with a scheme in angle brackets. */
const angleBracketLink = new RegExp(
	String.raw`<(?<target>[a-z][a-z0-9+.-]{1,31}:[^\s<>${mask}]*)>`,
	'dgiu'
);

/** An address written on its own that begins with `http://` or `https://`. */
const addressWithScheme = new RegExp(
	String.raw`(?<![${word}])https?://[${word}]${addressCharacter}*`,
	'giu'
);

/** An email address. */
const emailAddress = new RegExp(
	String.raw`(?<![${word}._%+-])[${word}._%+-]+@${label}(?:\.${label})+${endOfDomainName}`,
	'giu'
);

/** An address written on its own that begins with `www.`. */
const addressWithWww = new RegExp(
	String.raw`(?<![${word}])www\.[${word}]${addressCharacter}*`,
	'giu'
);

/**
 * A domain name written on its own, as long as its labels go, with its port
 * and path, if any.
 */
const domainName = new RegExp(
	String.raw`(?<![${word}]|[${word}]\.)(?<host>${label}(?:\.${label})+)${endOfDomainName}` +
		String.raw`(?<rest>(?::[0-9]+)?(?:[/?#]${addressCharacter}*)?)`,
	'gu'
);

/**
 * Finds the web addresses in a text, and masks them, the link targets and
 * the email addresses, so that the search for mentions does not look in them.
 * A link's text is left as it is, unless it is itself a web address.
 *
 * The web addresses are the targets of Markdown links and of angle-bracket
 * links, other than email addresses; addresses written on their own that
 * begin with `http://`, `https://` or `www.`; and domain names written on
 * their own whose last label is a top-level domain in the Public Suffix List.
 * A domain name written on its own, with no port or path, that `isName` takes
 * for a name is left as it is, also in a link's text.
 *
 * It also finds the email addresses, written on their own or in a `mailto:`
 * link's target, so that they can be marked; they are no web addresses.
 */
export function findWebAddresses(
	text: string,
	isName: (domainName: string) => boolean = () => false
): WebAddresses {
	const found: FoundWebAddress[] = [];
	const emails: FoundWebAddress[] = [];
	let masked = text;

	/**
	 * Masks the stretch, and keeps it as a web address, or as an email
	 * address, or, for a `mailto:` link target, keeps the email addresses in it.
	 */
	function take(start: number, end: number, kind: 'web' | 'email' | 'mailto' = 'web') {
		if (start >= end) return;
		masked = masked.slice(0, start) + mask.repeat(end - start) + masked.slice(end);
		const address = text.slice(start, end);
		if (kind === 'web') found.push({ address, start, end });
		else if (kind === 'email') emails.push({ address, start, end });
		else {
			for (const m of address.matchAll(emailAddress)) {
				emails.push({ address: m[0], start: start + m.index, end: start + m.index + m[0].length });
			}
		}
	}

	/** The kind of a link's target: a web address, or a `mailto:` link's. */
	const targetKind = (target: string) => (/^mailto:/i.test(target) ? 'mailto' : 'web');

	/**
	 * Takes the targets of the Markdown links in the stretch of the text that
	 * begins at the offset, and those of the links in their texts, such as an
	 * image in a link.
	 */
	function takeLinks(stretch: string, offset: number) {
		for (const m of stretch.matchAll(markdownLink)) {
			const [start, end] = m.indices!.groups!.target.map((i) => offset + i);
			const angled = m.groups!.target.startsWith('<');
			const target = angled ? [start + 1, end - 1] : [start, end];
			take(target[0], target[1], targetKind(text.slice(target[0], target[1])));
			takeLinks(m.groups!.text, offset + m.indices!.groups!.text[0]);
		}
	}

	// Each kind in turn, on the text with the kinds before it masked, so that
	// an address inside one already found is not found again.
	takeLinks(masked, 0);
	for (const m of masked.matchAll(angleBracketLink)) {
		const [start, end] = m.indices!.groups!.target;
		take(start, end, targetKind(m.groups!.target));
	}
	for (const m of masked.matchAll(addressWithScheme)) {
		take(m.index, m.index + trimmed(m[0]).length);
	}
	for (const m of masked.matchAll(emailAddress)) {
		take(m.index, m.index + m[0].length, 'email');
	}
	for (const m of masked.matchAll(addressWithWww)) {
		take(m.index, m.index + trimmed(m[0]).length);
	}
	for (const m of masked.matchAll(domainName)) {
		const host = longestDomainName(m.groups!.host);
		if (host === undefined) continue;
		const rest = host === m.groups!.host && m.groups!.rest ? trimmed(m.groups!.rest) : '';
		if (rest === '' && isName(host)) continue;
		take(m.index, m.index + host.length + rest.length);
	}

	found.sort((a, b) => a.start - b.start);
	emails.sort((a, b) => a.start - b.start);
	return { masked, webAddresses: found, emailAddresses: emails };
}

/**
 * The longest domain name that the host begins with, of two labels or more,
 * whose last label is a top-level domain in the Public Suffix List, or
 * undefined if there is none: `example.com` in `example.com.Där`, and none in
 * `t.ex`.
 */
function longestDomainName(host: string): string | undefined {
	for (let name = host; name.includes('.'); name = name.slice(0, name.lastIndexOf('.'))) {
		// No domain name is longer than 253 characters.
		if (name.length <= 253 && parse(name.toLowerCase()).isIcann) return name;
	}
	return undefined;
}

/**
 * The punctuation that may end a sentence or the emphasis around an address,
 * but not the address itself, at the end of a text: some of the ASCII marks,
 * and any other mark of punctuation, of any script, such as "。" or "।".
 */
const trailingPunctuation = /(?:[.,:;!?*_~]|(?=\P{ASCII})\p{P})$/u;

/**
 * An address written on its own, without the punctuation that ends the
 * sentence or the emphasis around it, and without a closing bracket that it
 * does not open, as in `(https://example.com)`, but with one that it does, as
 * in `https://example.com/a_(b)`.
 */
function trimmed(address: string): string {
	let rest = address;
	for (;;) {
		const closing = /\p{Pe}$/u.test(rest);
		const unopened = closing && count(rest, /\p{Pe}/gu) > count(rest, /\p{Ps}/gu);
		if (closing ? !unopened : !trailingPunctuation.test(rest)) return rest;
		rest = rest.replace(/.$/u, '');
	}
}

function count(text: string, characters: RegExp): number {
	return text.match(characters)?.length ?? 0;
}

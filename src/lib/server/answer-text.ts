// An answer's text as the side sheet shows it: its Markdown rendered as HTML,
// as the provider's app would show it, or its raw text, each with the hits,
// the other web addresses and the email addresses marked where the analysis
// found them. It runs on the server, and what it gives passes through a
// sanitiser, so that nothing in an answer can act in the page.
import type { Definition, List, Nodes, PhrasingContent, RootContent } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';
import sanitizeHtml from 'sanitize-html';
import type { Position } from '#lib/analysis/index.ts';
import { m } from '#lib/paraglide/messages.js';
import type { AnswerBehind } from './metrics.ts';

/** An answer's text, as HTML that the page may show as it is. */
export interface AnswerText {
	/** Its Markdown, formatted, with headings one level down, raw HTML as text and links only to the web and email. */
	formatted: string;
	/** Its text as it is, to be shown wrapped and monospace. */
	raw: string;
}

/**
 * An answer's text, formatted and raw, with its marks: a mention, highlighted,
 * the own brand's apart from a competitor's; a citation, whether a web address
 * or a link; another web address; and an email address. Where marks overlap,
 * the longest wins. Each mark has a tooltip in `data-tip`, and one outside a
 * link takes the focus, so that its tooltip also shows on keyboard focus; a
 * link takes it itself.
 */
export function answerText({
	text,
	positions
}: Pick<AnswerBehind, 'text' | 'positions'>): AnswerText {
	const marks = marksOf(positions);
	return {
		formatted: sanitised(new Formatter(text, marks).document()),
		raw: sanitised(rawStretch(text, 0, text.length, marks))
	};
}

/** Where a node of the syntax tree is in the text. */
type NodePosition = NonNullable<Nodes['position']>;

// The marks.

type MarkKind = 'mention' | 'citation' | 'address' | 'email';

/** A stretch of the text to mark, as one kind of mark, with its tooltip. */
interface Mark extends Position {
	kind: MarkKind;
	/** Whether it is the own brand's, which is marked apart from a competitor's. */
	own: boolean;
	/** The tooltip, one line to each line of the text. */
	tip: string;
}

/** The marks of the positions, in the order of the text, none of them overlapping: the longest of those that do wins. */
function marksOf({ mentions, webAddresses, emailAddresses }: AnswerBehind['positions']): Mark[] {
	const all: Mark[] = [
		...mentions.flatMap(({ brand, own, nameVariant, positions }) =>
			positions.map((p) => ({
				...p,
				kind: 'mention' as const,
				own,
				tip: m.mark_mention({ brand, nameVariant })
			}))
		),
		...webAddresses.map(({ position, citations }) =>
			citations.length === 0
				? { ...position, kind: 'address' as const, own: false, tip: m.mark_web_address() }
				: {
						...position,
						kind: 'citation' as const,
						own: citations.some((c) => c.own),
						tip: citations
							.map(({ brand, domain, address }) => m.mark_citation({ brand, domain, address }))
							.join('\n')
					}
		),
		...emailAddresses.map((p) => ({
			...p,
			kind: 'email' as const,
			own: false,
			tip: m.mark_email_address()
		}))
	];
	const kept: Mark[] = [];
	// The longest first; of marks as long, the first given, the own brand's mentions before others.
	for (const mark of all.toSorted((a, b) => b.end - b.start - (a.end - a.start))) {
		if (!kept.some((k) => k.start < mark.end && mark.start < k.end)) kept.push(mark);
	}
	return kept.sort((a, b) => a.start - b.start);
}

const markClasses: Record<MarkKind, string> = {
	mention: 'mark-mention',
	citation: 'mark-citation',
	address: 'mark-address',
	email: 'mark-email'
};

/** The attributes that make an element a mark: its classes, the small "cited" of a citation, and its tooltip. */
function markAttributes(mark: Mark): string {
	const cited = mark.kind === 'citation' ? ` data-cited="${escaped(m.mark_cited())}"` : '';
	const own = mark.own ? ' mark-own' : '';
	return ` class="${markClasses[mark.kind]}${own}"${cited} data-tip="${escaped(mark.tip)}"`;
}

/** The element of a mark, which takes the focus unless it is in a link, which takes it itself. */
function marked(mark: Mark, html: string, focusable: boolean): string {
	const element = mark.kind === 'mention' ? 'mark' : 'span';
	const focus = focusable ? ' tabindex="0"' : '';
	return `<${element}${markAttributes(mark)}${focus}>${html}</${element}>`;
}

/** The text from `from` to `to`, as it is, with the marks that lie within it. */
function rawStretch(text: string, from: number, to: number, marks: Mark[]): string {
	let html = '';
	let at = from;
	for (const mark of marks) {
		if (mark.start < at || mark.end > to) continue;
		html += escaped(text.slice(at, mark.start));
		html += marked(mark, escaped(text.slice(mark.start, mark.end)), true);
		at = mark.end;
	}
	return html + escaped(text.slice(at, to));
}

// The formatted text.

/** A link may point only to the web or to an email address. */
const linkable = (url: string) => /^(?:https?|mailto):/i.test(url);

/** A Markdown character reference, which the parser writes as the character it stands for. */
const characterReference = /^&(?:#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[A-Za-z][A-Za-z0-9]{1,31});/;

/** The ASCII punctuation, which a backslash escapes in Markdown. */
const asciiPunctuation = /^[!-/:-@[-`{-~]$/;

/** Renders the Markdown of an answer's text as HTML, with its marks, from its syntax tree. */
class Formatter {
	readonly text: string;
	readonly marks: Mark[];
	/** The link reference definitions, by their identifiers. */
	readonly definitions = new Map<string, Definition>();

	constructor(text: string, marks: Mark[]) {
		this.text = text;
		this.marks = marks;
	}

	document(): string {
		const tree = fromMarkdown(this.text, {
			extensions: [gfm()],
			mdastExtensions: [gfmFromMarkdown()]
		});
		const collect = (node: Nodes) => {
			if (node.type === 'definition') this.definitions.set(node.identifier, node);
			if ('children' in node) node.children.forEach(collect);
		};
		collect(tree);
		return this.blocks(tree.children);
	}

	blocks(nodes: RootContent[], tight = false): string {
		return nodes
			.map((node) => this.block(node, tight))
			.filter((html) => html !== '')
			.join('\n');
	}

	block(node: RootContent, tight = false, prefix = ''): string {
		switch (node.type) {
			case 'paragraph':
				return tight
					? prefix + this.phrasing(node.children)
					: `<p>${prefix}${this.phrasing(node.children)}</p>`;
			case 'heading': {
				// One level down, below the page's own headings.
				const level = Math.min(node.depth + 1, 6);
				return `<h${level}>${this.phrasing(node.children)}</h${level}>`;
			}
			case 'thematicBreak':
				return '<hr />';
			case 'blockquote':
				return `<blockquote>\n${this.blocks(node.children)}\n</blockquote>`;
			case 'list':
				return this.list(node);
			case 'code':
				return `<pre><code>${this.leaf(node.value, this.codeContent(node.position), true)}</code></pre>`;
			case 'html':
				// Raw HTML is shown as text, line by line.
				return `<p class="literal">${this.leaf(node.value, this.range(node.position), true)}</p>`;
			case 'definition':
				return '';
			case 'footnoteDefinition':
				return this.withPrefix(
					node.children,
					`<sup>${escaped(node.label ?? node.identifier)}</sup> `
				);
			case 'table': {
				const [head, ...body] = node.children.map((row, r) =>
					row.children
						.map((cell, c) => {
							const element = r === 0 ? 'th' : 'td';
							const align = node.align?.[c] ? ` align="${node.align[c]}"` : '';
							return `<${element}${align}>${this.phrasing(cell.children)}</${element}>`;
						})
						.join('\n')
				);
				const rows = body.map((row) => `<tr>\n${row}\n</tr>`).join('\n');
				return (
					`<div class="table"><table>\n<thead>\n<tr>\n${head}\n</tr>\n</thead>\n` +
					(rows === '' ? '' : `<tbody>\n${rows}\n</tbody>\n`) +
					'</table></div>'
				);
			}
			default:
				return this.phrasing([node as PhrasingContent]);
		}
	}

	list(list: List): string {
		const loose = list.spread === true || list.children.some((item) => item.spread === true);
		const start =
			list.ordered && list.start != null && list.start !== 1 ? ` start="${list.start}"` : '';
		const element = list.ordered ? 'ol' : 'ul';
		const items = list.children.map((item) => {
			// A task list item's box, as a character: a form field would ask to be filled in.
			const box = item.checked === true ? '☑ ' : item.checked === false ? '☐ ' : '';
			const content = loose
				? this.withPrefix(item.children, box)
				: this.withPrefix(item.children, box, true);
			return loose ? `<li>\n${content}\n</li>` : `<li>${content}</li>`;
		});
		return `<${element}${start}>\n${items.join('\n')}\n</${element}>`;
	}

	/** The blocks, with the prefix at the start of the first, if it is a paragraph, and else before them. */
	withPrefix(nodes: RootContent[], prefix: string, tight = false): string {
		if (prefix === '') return this.blocks(nodes, tight);
		const [first, ...rest] = nodes;
		if (first?.type !== 'paragraph') return prefix + this.blocks(nodes, tight);
		return [this.block(first, tight, prefix), this.blocks(rest, tight)]
			.filter((html) => html !== '')
			.join('\n');
	}

	phrasing(nodes: PhrasingContent[], inLink = false): string {
		return nodes.map((node) => this.inline(node, inLink)).join('');
	}

	inline(node: PhrasingContent, inLink: boolean): string {
		switch (node.type) {
			case 'text':
				return this.leaf(node.value, this.range(node.position), false, inLink);
			case 'emphasis':
				return `<em>${this.phrasing(node.children, inLink)}</em>`;
			case 'strong':
				return `<strong>${this.phrasing(node.children, inLink)}</strong>`;
			case 'delete':
				return `<del>${this.phrasing(node.children, inLink)}</del>`;
			case 'inlineCode':
				return `<code>${this.leaf(node.value, this.codeSpanContent(node.position), true, inLink)}</code>`;
			case 'break':
				return '<br />\n';
			case 'html':
				return this.leaf(node.value, this.range(node.position), true, inLink);
			case 'link':
				return this.link(node.url, node.position, [node.position], () =>
					this.phrasing(node.children, true)
				);
			case 'linkReference': {
				const definition = this.definitions.get(node.identifier);
				return this.link(
					definition?.url ?? '',
					node.position,
					[node.position, definition?.position],
					() => this.phrasing(node.children, true)
				);
			}
			case 'image':
				return this.link(node.url, node.position, [node.position], () =>
					escaped(node.alt || node.url)
				);
			case 'imageReference': {
				const definition = this.definitions.get(node.identifier);
				return this.link(
					definition?.url ?? '',
					node.position,
					[node.position, definition?.position],
					() => escaped(node.alt || definition?.url || '')
				);
			}
			case 'footnoteReference':
				return `<sup>${escaped(node.label ?? node.identifier)}</sup>`;
			default:
				return '';
		}
	}

	/**
	 * A link, or an image, which is shown as a link to it, so that it loads
	 * nothing: one that may not be followed shows as the Markdown it is
	 * written as. The link is marked by the longest mark, other than a
	 * mention, in the stretches its target is written in, and within it only
	 * mentions are marked.
	 */
	link(
		url: string,
		position: NodePosition | undefined,
		written: (NodePosition | undefined)[],
		content: () => string
	): string {
		const [from, to] = this.range(position);
		if (!linkable(url)) return rawStretch(this.text, from, to, this.marks);
		const [mark] = this.marks
			.filter(
				(mark) =>
					mark.kind !== 'mention' &&
					written.some((p) => {
						const [start, end] = this.range(p);
						return p !== undefined && start <= mark.start && mark.end <= end;
					})
			)
			.toSorted((a, b) => b.end - b.start - (a.end - a.start));
		const attributes = mark === undefined ? '' : markAttributes(mark);
		return `<a href="${escaped(url)}" target="_blank" rel="noopener noreferrer"${attributes}>${content()}</a>`;
	}

	/** Where a node is in the text, from its first character to the one after its last. */
	range(position: NodePosition | undefined): [number, number] {
		return [position?.start.offset ?? 0, position?.end.offset ?? 0];
	}

	/** Where the content of a code span is: within its backticks. */
	codeSpanContent(position: NodePosition | undefined): [number, number] {
		const [from, to] = this.range(position);
		const ticks = /^`+/.exec(this.text.slice(from, to))?.[0].length ?? 0;
		return [from + ticks, to - ticks];
	}

	/** Where the content of a code block is: after the line of a fence, if it has one. */
	codeContent(position: NodePosition | undefined): [number, number] {
		const [from, to] = this.range(position);
		if (!/^ {0,3}(?:`{3,}|~{3,})/.test(this.text.slice(from, to))) return [from, to];
		const lineEnd = this.text.indexOf('\n', from);
		return [lineEnd === -1 ? to : Math.min(lineEnd + 1, to), to];
	}

	/**
	 * A node's value, escaped, with the marks that its characters lie within,
	 * only mentions within a link. The value is what the Markdown writes in the
	 * stretch of the text, which it is traced back to character by character.
	 */
	leaf(value: string, [from, to]: [number, number], literal: boolean, inLink = false): string {
		const { starts, ends } = traced(value, this.text, from, to, literal);
		const markOf = (i: number) =>
			this.marks.find(
				(mark) =>
					(!inLink || mark.kind === 'mention') && mark.start <= starts[i] && ends[i] <= mark.end
			);
		let html = '';
		for (let i = 0; i < value.length;) {
			const mark = markOf(i);
			let next = i + 1;
			while (next < value.length && markOf(next) === mark) next++;
			const piece = escaped(value.slice(i, next));
			html += mark === undefined ? piece : marked(mark, piece, !inLink);
			i = next;
		}
		return html;
	}
}

/**
 * Where each code unit of a node's value comes from in the stretch of the
 * text that the node is written in: the value leaves out the prefixes of its
 * lines, such as a quote's, and the spaces that end them, and outside code
 * it writes a backslash escape or a character reference as the character it
 * stands for. A code span writes a line ending as a space.
 */
function traced(
	value: string,
	text: string,
	from: number,
	to: number,
	literal: boolean
): { starts: number[]; ends: number[] } {
	const starts: number[] = [];
	const ends: number[] = [];
	const take = (units: number, start: number, end: number) => {
		for (let k = 0; k < units; k++) {
			starts.push(start);
			ends.push(end);
		}
	};
	let j = from;
	for (let i = 0; i < value.length;) {
		const c = value[i];
		if (!literal && text[j] === '\\' && j + 1 < to && asciiPunctuation.test(text[j + 1])) {
			if (text[j + 1] === c) {
				take(1, j, j + 2);
				i++;
				j += 2;
				continue;
			}
		}
		const reference =
			literal || text[j] !== '&' ? null : characterReference.exec(text.slice(j, to));
		if (reference && !value.startsWith(reference[0], i)) {
			const units = String.fromCodePoint(value.codePointAt(i)!).length;
			take(units, j, j + reference[0].length);
			i += units;
			j += reference[0].length;
		} else if (j < to && text[j] === c) {
			take(1, j, j + 1);
			i++;
			j++;
		} else if (j < to && c === ' ' && (text[j] === '\n' || text[j] === '\r')) {
			const units = text.startsWith('\r\n', j) ? 2 : 1;
			take(1, j, j + units);
			i++;
			j += units;
		} else if (j < to && /[ \t>]/.test(text[j])) {
			j++;
		} else {
			// Whatever else the parser changed, character for character.
			take(1, Math.min(j, to), Math.min(j + 1, to));
			i++;
			j++;
		}
	}
	return { starts, ends };
}

/** The text, with the characters that HTML gives a meaning written as references. */
function escaped(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');
}

/** The classes of the marks, one of which an element may have, with that of the own brand's. */
const markClassList = [...Object.values(markClasses), 'mark-own'];

/**
 * The HTML with only the elements and attributes that the formatted text is
 * written with, and links only to the web and to email addresses, so that
 * nothing from an answer can act in the page, whatever slipped through.
 */
function sanitised(html: string): string {
	const mark = ['data-tip', 'data-cited', 'tabindex'];
	return sanitizeHtml(html, {
		allowedTags: [
			'h2',
			'h3',
			'h4',
			'h5',
			'h6',
			'p',
			'br',
			'hr',
			'blockquote',
			'ul',
			'ol',
			'li',
			'pre',
			'code',
			'em',
			'strong',
			'del',
			'sup',
			'a',
			'div',
			'table',
			'thead',
			'tbody',
			'tr',
			'th',
			'td',
			'mark',
			'span'
		],
		allowedAttributes: {
			a: ['href', 'target', 'rel', 'data-tip', 'data-cited'],
			mark,
			span: mark,
			ol: ['start'],
			th: ['align'],
			td: ['align']
		},
		allowedClasses: {
			a: markClassList,
			mark: markClassList,
			span: markClassList,
			p: ['literal'],
			div: ['table']
		},
		allowedSchemes: ['http', 'https', 'mailto'],
		allowedSchemesAppliedToAttributes: ['href'],
		allowProtocolRelative: false,
		disallowedTagsMode: 'escape'
	});
}

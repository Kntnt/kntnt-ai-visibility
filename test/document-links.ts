// The check of the links in the project's documents: every relative link
// must lead to a file that exists, and every anchor to a heading in it, by
// the anchors that GitHub gives the headings.

import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import GithubSlugger from 'github-slugger';
import type { Nodes, Root } from 'mdast';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { gfmFromMarkdown } from 'mdast-util-gfm';
import { gfm } from 'micromark-extension-gfm';

/**
 * The relative links in the documents, by their paths under `root`, that
 * lead nowhere, each as `<document>:<line>: <target> <what is wrong>`.
 */
export async function brokenLinks(root: string, documents: string[]): Promise<string[]> {
	const anchors = new Map<string, Promise<Set<string>>>();
	const anchorsOf = (path: string) => {
		if (!anchors.has(path)) anchors.set(path, readFile(join(root, path), 'utf8').then(headings));
		return anchors.get(path)!;
	};

	const broken: string[] = [];
	for (const document of documents) {
		const tree = parse(await readFile(join(root, document), 'utf8'));
		for (const { url, line } of linksIn(tree)) {
			if (!isRelative(url)) continue;
			const [target, anchor] = splitAnchor(url);
			const path = target === '' ? document : normalize(join(dirname(document), target));
			if (!existsSync(join(root, path))) {
				broken.push(`${document}:${line}: ${url} leads to no file`);
			} else if (anchor !== undefined && !(await anchorsOf(path)).has(anchor)) {
				broken.push(`${document}:${line}: ${url} names no heading in ${path}`);
			}
		}
	}
	return broken;
}

/** The anchors of the headings of a Markdown document, by its path, as GitHub makes them. */
export async function anchorsIn(path: string): Promise<Set<string>> {
	return headings(await readFile(path, 'utf8'));
}

function parse(text: string): Root {
	return fromMarkdown(text, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}

/** Every link's target, with its line: links, images and the definitions of references. */
function* linksIn(node: Nodes): Generator<{ url: string; line: number }> {
	if (node.type === 'link' || node.type === 'image' || node.type === 'definition') {
		yield { url: node.url, line: node.position?.start.line ?? 0 };
	}
	if ('children' in node) for (const child of node.children) yield* linksIn(child);
}

/** Whether a target is in the repository: neither a scheme, such as `https:`, nor `//`. */
function isRelative(url: string): boolean {
	return !/^[a-z][a-z0-9+.-]*:/i.test(url) && !url.startsWith('//');
}

/** A target's path and its anchor, if it has one, each decoded. */
function splitAnchor(url: string): [string, string | undefined] {
	const hash = url.indexOf('#');
	if (hash === -1) return [decodeURIComponent(url), undefined];
	return [decodeURIComponent(url.slice(0, hash)), decodeURIComponent(url.slice(hash + 1))];
}

/** The anchors of a Markdown document's headings, as GitHub makes them, a repeated one with `-1`, `-2`… */
function headings(text: string): Set<string> {
	const slugger = new GithubSlugger();
	const anchors = new Set<string>();
	const visit = (node: Nodes) => {
		if (node.type === 'heading') anchors.add(slugger.slug(textOf(node)));
		else if ('children' in node) node.children.forEach(visit);
	};
	visit(parse(text));
	return anchors;
}

/** A node's text as GitHub shows it, without its marks. */
function textOf(node: Nodes): string {
	if (node.type === 'text' || node.type === 'inlineCode') return node.value;
	if ('children' in node) return node.children.map(textOf).join('');
	return '';
}

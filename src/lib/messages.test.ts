import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';

// The interface's texts: one file of messages per language, by Paraglide's
// project, whose base language is the one the source texts are written in.

const project = readJson('../../project.inlang/settings.json') as {
	baseLocale: string;
	locales: string[];
};

function readJson(path: string): unknown {
	return JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
}

/** The messages of a language, by key. */
function messagesOf(language: string): Record<string, unknown> {
	const messages = readJson(`../../messages/${language}.json`) as Record<string, unknown>;
	delete messages.$schema;
	return messages;
}

/** The variables of a message, such as `length` in "At least {length} characters.", in order of name. */
function variablesOf(message: unknown): string[] {
	const text = typeof message === 'string' ? message : JSON.stringify(message);
	return [...new Set(Array.from(text.matchAll(/\{\s*(\w+)\s*\}/g), (match) => match[1]))].sort();
}

const isText = (message: unknown) => typeof message !== 'string' || message.trim() !== '';

const source = messagesOf(project.baseLocale);
const translations = project.locales.filter((language) => language !== project.baseLocale);

test('the interface is in British English with a Swedish translation', () => {
	expect(project.baseLocale).toBe('en');
	expect(translations).toContain('sv');
});

test('every source text has a text', () => {
	expect(Object.keys(source).filter((key) => !isText(source[key]))).toEqual([]);
});

describe.for(translations)('the translation into %s', (language) => {
	const translation = messagesOf(language);

	test('translates every message', () => {
		const missing = Object.keys(source).filter(
			(key) => !(key in translation) || !isText(translation[key])
		);
		expect(missing).toEqual([]);
	});

	test('has no message that the source texts lack', () => {
		expect(Object.keys(translation).filter((key) => !(key in source))).toEqual([]);
	});

	test('uses the same variables as each source text', () => {
		const differing = Object.keys(source)
			.filter((key) => key in translation)
			.filter((key) => variablesOf(source[key]).join() !== variablesOf(translation[key]).join());
		expect(differing).toEqual([]);
	});
});

import type { Draft } from './draft.svelte.ts';

// The changes to the endings that Settings' Organisation section puts in the
// draft: each ending added or removed is a change of its own,
// `organisation.ending:<ending>`, so that a save keeps those that another
// session added or removed meanwhile.

const of = 'organisation.ending:';

/** The endings as the draft gives them: those held, less those it removes, and then those it adds, in the order added. */
export function endingsOf(draft: Draft): string[] {
	const removed = new Set(
		draft.edits.flatMap((edit) => (edit.edit === 'remove-ending' ? [edit.ending] : []))
	);
	return [
		...draft.held.organisation.endings.filter((ending) => !removed.has(ending)),
		...draft.edits.flatMap((edit) => (edit.edit === 'add-ending' ? [edit.ending] : []))
	];
}

/** Whether the draft adds or removes an ending. */
export function endingsChanged(draft: Draft): boolean {
	return draft.edits.some((edit) => edit.edit === 'add-ending' || edit.edit === 'remove-ending');
}

/** Puts the endings in the draft, as those added to the endings held and those removed from them. */
export function setEndings(draft: Draft, endings: string[]): void {
	const held = draft.held.organisation.endings;
	draft.unsetAll(of);
	for (const ending of new Set(endings)) {
		if (!held.includes(ending)) draft.set(`${of}${ending}`, { edit: 'add-ending', ending });
	}
	for (const ending of held) {
		if (!endings.includes(ending)) draft.set(`${of}${ending}`, { edit: 'remove-ending', ending });
	}
}

import { getContext, setContext } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { problemInWords } from '#lib/settings-errors.ts';
import {
	applyEdits,
	type Edit,
	type HeldSettings,
	type ItemRef,
	type SettingsError
} from '../../worker/settings/edits.ts';

// The draft of Settings: the changes to the settings that an administrator
// has made in the browser tab and not yet saved (ADR 0003). It holds them as
// the fields changed, each under a key of its own, such as
// `organisation.name`, with the edit that saves it, never as copies of whole
// lists, so that saving writes only those fields.
//
// Each section of Settings is a component of its own that puts its kind of
// edits in the draft and marks the fields it has changed. It finds the draft
// with `useDraft()`, shows what the draft holds, or else what is held, and
// changes a field through `draft.field(...)`, or with `draft.set(...)` and
// `draft.unset(...)` for an item added or removed. The draft, its bar, the
// review and the save know no section.

/** A change in the draft: the edit that saves it, and the value that its field shows meanwhile. */
interface Change {
	edit: Edit;
	value: unknown;
}

/** A field of the settings, as a section shows and changes it in the draft. */
export interface DraftField<T> {
	/** What the draft holds, or else what is held. Set, it puts a change in the draft, or takes it out where the value is what is held. */
	value: T;
	/** Whether the draft holds a change of it. */
	readonly changed: boolean;
	/** The rules that it breaks, in words, as the latest check of the draft found them. */
	readonly errors: string[];
}

/** What a field of the settings is, for `Draft.field`. */
export interface FieldOf<T> {
	/** What is held, which the field shows while the draft holds no change of it. */
	held: () => T;
	/** The edit that saves a value. */
	edit: (value: T) => Edit;
	/** The item it is a field of, and its name, as the settings module names them in its errors. */
	at: ItemRef;
	name: string;
	/** Whether two values are the same; by default, whether they are the same as JSON. */
	same?: (a: T, b: T) => boolean;
}

export class Draft {
	readonly #held: () => HeldSettings;
	readonly #providers: () => string[];
	readonly #changes = new SvelteMap<string, Change>();

	/** The rules that the draft breaks, at their items and fields, as the latest check of it found them. */
	errors = $state<SettingsError[]>([]);

	/**
	 * A draft of changes to the settings held, which can change as the page
	 * loads them again. `providers` are the names of the providers the tool
	 * can ask.
	 */
	constructor(held: () => HeldSettings, providers: () => string[]) {
		this.#held = held;
		this.#providers = providers;
	}

	/** The settings as they were held when the page last loaded them. */
	get held(): HeldSettings {
		return this.#held();
	}

	/** How many changes the draft holds: one for each field changed, and each item added or removed. */
	get count(): number {
		return this.#changes.size;
	}

	/**
	 * The edits that save the draft, in an order that the settings module
	 * can apply: the items added, or brought back, first; then the changes to
	 * fields, with those of one item as one edit; and the items removed, or
	 * archived, last.
	 */
	readonly edits: Edit[] = $derived.by(() =>
		inOrder([...this.#changes.values()].map((c) => c.edit))
	);

	/** The settings that saving the draft would give, as far as the browser can tell. */
	readonly after: HeldSettings = $derived.by(
		() => applyEdits($state.snapshot(this.held), this.edits, this.#providers()).after
	);

	/** Whether the draft holds a change under the key. */
	has(key: string): boolean {
		return this.#changes.has(key);
	}

	/** The value of the change under the key, if any. */
	value<T>(key: string): T | undefined {
		return this.#changes.get(key)?.value as T | undefined;
	}

	/** Puts a change in the draft under the key, in place of any there, with the value its field shows. */
	set(key: string, edit: Edit, value: unknown = edit): void {
		this.#changes.set(key, { edit, value });
	}

	/** Takes the change under the key out of the draft. */
	unset(key: string): void {
		this.#changes.delete(key);
	}

	/** Takes every change whose key starts with the prefix out of the draft, such as those of an item removed. */
	unsetAll(prefix: string): void {
		for (const key of [...this.#changes.keys()])
			if (key.startsWith(prefix)) this.#changes.delete(key);
	}

	/** Throws every change away. */
	discard(): void {
		this.#changes.clear();
		this.errors = [];
	}

	/** A field of the settings, under its key in the draft. */
	field<T>(key: string, of: FieldOf<T>): DraftField<T> {
		const same = of.same ?? ((a: T, b: T) => JSON.stringify(a) === JSON.stringify(b));
		const read = () => (this.has(key) ? this.value<T>(key)! : of.held());
		const write = (value: T) => {
			if (same(value, of.held())) this.unset(key);
			else this.set(key, of.edit(value), value);
		};
		const changed = () => this.has(key);
		const errors = () => this.errorsAt(of.at, of.name);
		return {
			get value() {
				return read();
			},
			set value(value: T) {
				write(value);
			},
			get changed() {
				return changed();
			},
			get errors() {
				return errors();
			}
		};
	}

	/**
	 * The rules broken at an item, in words, as the latest check of the draft
	 * found them: at one of its fields, or, with none given, at the item itself.
	 */
	errorsAt(at: ItemRef, field?: string): string[] {
		const words = this.errors
			.filter((error) => sameItem(error.at, at) && error.field === field)
			.map((error) => problemInWords(error.problem));
		return words.filter((word, i) => words.indexOf(word) === i);
	}
}

/** Whether two references name the same item. */
function sameItem(a: ItemRef, b: ItemRef): boolean {
	return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The edits in the order the settings module can apply them, whatever order
 * they were made in: an item is added before its fields change, and its
 * fields change before it is removed. The changes to the fields of one item
 * become one edit, so that the fields that must be set together, such as a
 * new schedule's, are.
 */
function inOrder(edits: Edit[]): Edit[] {
	const ordered: Edit[] = [];
	const ofItem: Record<string, { set: Record<string, unknown> }> = {};
	for (const edit of edits.toSorted((a, b) => phase(a) - phase(b))) {
		if (!('set' in edit)) {
			ordered.push(edit);
			continue;
		}
		const item = `${edit.edit} ${'id' in edit ? edit.id : 'provider' in edit ? edit.provider : ''}`;
		const earlier = ofItem[item];
		if (earlier) earlier.set = mergedSets(earlier.set, edit.set);
		else {
			const merged = { ...edit, set: { ...edit.set } as Record<string, unknown> };
			ofItem[item] = merged;
			ordered.push(merged as Edit);
		}
	}
	return ordered;
}

/** When an edit is applied: an item added or brought back first, then its fields, then its removal. */
function phase({ edit }: Edit): number {
	if (edit.startsWith('add-') || edit === 'bring-back-question') return 0;
	if (edit.startsWith('remove-') || edit === 'archive-question' || edit === 'reword-question') {
		return 2;
	}
	return 1;
}

/** Two sets of fields as one, where a field that holds fields of its own, such as a question's groups, holds both's. */
function mergedSets(
	a: Record<string, unknown>,
	b: Record<string, unknown>
): Record<string, unknown> {
	const merged = { ...a };
	for (const [field, value] of Object.entries(b)) {
		const before = merged[field];
		merged[field] = isRecord(before) && isRecord(value) ? { ...before, ...value } : value;
	}
	return merged;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const key = Symbol('draft');

/** Gives the page's sections the draft. */
export function provideDraft(draft: Draft): Draft {
	return setContext(key, draft);
}

/** The draft of the page, for a section of Settings. */
export function useDraft(): Draft {
	return getContext<Draft>(key);
}

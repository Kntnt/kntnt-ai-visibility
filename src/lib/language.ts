import type { Locale } from '#lib/paraglide/runtime.js';

/**
 * The languages of the interface, by Paraglide's name for each, which is the
 * language alone, so that Paraglide finds it among the browser's preferred
 * languages from any variant of it, such as `sv-FI` or `en-US`. Each has:
 *
 * - `tag`, the language as written, British English and Swedish as in
 *   Sweden, for the page's `lang` and for `Intl`;
 * - `name`, the name the switch gives it, in its own language.
 */
export const languages = {
	en: { tag: 'en-GB', name: 'English' },
	sv: { tag: 'sv-SE', name: 'Svenska' }
} as const satisfies Record<Locale, { tag: string; name: string }>;

/** A language of the interface, such as `sv`. */
export type Language = Locale;

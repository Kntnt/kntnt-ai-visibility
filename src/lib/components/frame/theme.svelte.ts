import { createContext } from 'svelte';
import { themeAttribute, themeCookie, themeLifetime, type Theme } from '#lib/theme.ts';

/**
 * The theme chosen in this browser, which the theme buttons show and change.
 * The root layout makes it from the theme the server drew the page in, and
 * it lasts as the browser moves from page to page, so that a choice holds
 * even where a page's data was loaded before it was made.
 */
export class ThemeChoice {
	current = $state<Theme>('auto');

	constructor(theme: Theme) {
		this.current = theme;
	}

	/** Draws the page in the theme, and keeps it in this browser's cookie for a year. */
	choose(theme: Theme): void {
		this.current = theme;
		document.documentElement.setAttribute(themeAttribute, theme);
		document.cookie = `${themeCookie}=${theme}; Path=/; Max-Age=${themeLifetime}; SameSite=Lax`;
	}
}

/** Gives the theme chosen, which the root layout sets, to every component below it. */
export const [getThemeChoice, setThemeChoice] = createContext<ThemeChoice>();

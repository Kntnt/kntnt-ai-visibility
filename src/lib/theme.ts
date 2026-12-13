// The theme a page is drawn in, which the server and the theme button share.

/** The themes to choose from: Auto follows the system's setting. */
export const themes = ['light', 'dark', 'auto'] as const;

/** A theme to choose. */
export type Theme = (typeof themes)[number];

/** The cookie that keeps the theme chosen in this browser. */
export const themeCookie = 'kav-theme';

/** How long the cookie keeps the choice, in seconds: a year. */
export const themeLifetime = 365 * 24 * 60 * 60;

/** The attribute of the `<html>` element that holds the theme, which the style sheet reads. */
export const themeAttribute = 'data-theme';

/** The theme that a cookie's value chooses: Auto unless it names another. */
export function chosenTheme(value: string | undefined): Theme {
	return themes.find((theme) => theme === value) ?? 'auto';
}

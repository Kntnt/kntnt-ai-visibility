import type { OverviewQuery } from '#lib/overview/address.ts';
import type { Organisation, Role } from '#lib/server/installation.ts';
import type { Theme } from '#lib/theme.ts';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Error {
			/**
			 * The reference of an unexpected error, such as `7F3A9C2D`, which the
			 * page shows and the log line of the error carries.
			 */
			reference?: string;
		}
		interface Locals {
			/**
			 * What the page shows instead of the tool, where the installation is not
			 * ready for it: one that has no administrator yet, or that holds several
			 * organisations and must be split.
			 */
			notice?: 'no administrator' | 'several organisations';
			/** The installation's organisation, once it has an administrator. */
			organisation?: Organisation;
			/** The user signed in, with their role from the database at this request. */
			user?: { id: string; name: string; email: string; role: Role };
			/** The theme chosen in this browser, which the page is drawn in. */
			theme: Theme;
		}
		interface PageData {
			/** Whether the page shows results, under which the footer says what the tool measures. */
			results?: boolean;
			/** On the Overview, the query string that chooses what it shows, which the header's link to it keeps. */
			overviewQuery?: OverviewQuery;
		}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};

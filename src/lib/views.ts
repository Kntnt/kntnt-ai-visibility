import { m } from '#lib/paraglide/messages.js';

// The views that the pages show, by name.

/** The title and text of the error page of a status: an address that leads nowhere, access refused, or any other error. */
export function errorPage(status: number): { title: string; text: string } {
	return status === 404
		? { title: m.error_not_found(), text: m.error_not_found_text() }
		: status === 403
			? { title: m.error_refused(), text: m.error_refused_text() }
			: { title: m.error_failed(), text: m.error_failed_text() };
}

/**
 * The name of the view that a page shows, as the tool's own header of its
 * printout gives it: the notice that takes the tool's place, the error
 * page's title, or the page's own name. A page of none, such as one a later
 * change adds, gives none.
 */
export function viewName({
	route,
	status,
	error,
	notice
}: {
	/** The page's route, such as `/sign-in`, or null for an address with none. */
	route: string | null;
	status: number;
	/** Whether the page is the error page. */
	error: boolean;
	notice?: 'no administrator' | 'several organisations';
}): string | undefined {
	if (notice === 'no administrator') return m.not_set_up_title();
	if (notice === 'several organisations') return m.several_organisations_title();
	if (error) return errorPage(status).title;
	switch (route) {
		case '/(tool)':
			return m.overview();
		case '/(tool)/settings':
			return m.settings();
		case '/(tool)/status':
			return m.status();
		case '/(tool)/destinations':
			return m.destinations();
		case '/sign-in':
			return m.sign_in();
		case '/set-up':
			return m.set_up_title();
		case '/set-password':
			return m.set_password_title();
		default:
			return undefined;
	}
}

import { toast } from 'svelte-sonner';
import { reloadData } from '#lib/outcome.ts';
import { m } from '#lib/paraglide/messages.js';

/**
 * Shows what one of Settings' users forms did, from what SvelteKit gives its
 * callback, `update`: puts its result in the page, and loads the users again
 * as `reloadData` does, so that where they can't be loaded the page stays as
 * it is, with the draft, rather than turning into an error page.
 */
export async function showDone(
	update: (options: { invalidateAll: boolean }) => Promise<void>
): Promise<void> {
	await update({ invalidateAll: false });
	await reloadData();
}

/**
 * Says, where one of Settings' users forms got no answer, that the tool
 * can't tell whether it was done, such as "The tool did not answer, so it
 * can’t tell whether Ada Lovelace was added.", and what the page now shows:
 * the users as they are, once it has loaded them again, or, where it can't,
 * what every page says of no answer, with the page as it was.
 */
export async function noAnswerToUsersForm(cantTell: string): Promise<void> {
	const reloaded = await reloadData();
	toast(cantTell, { description: reloaded ? m.users_as_they_are() : m.outcome_no_answer() });
}

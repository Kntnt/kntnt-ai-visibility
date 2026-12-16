import { toast } from 'svelte-sonner';
import { reloadData } from '#lib/outcome.ts';
import { m } from '#lib/paraglide/messages.js';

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

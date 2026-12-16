import { toast } from 'svelte-sonner';
import { keySecretRefusalText, type DestinationRefusal } from '#lib/destinations.ts';
import {
	isDetour,
	messageOf,
	takeDetour,
	type Common,
	type Failure,
	type Outcome
} from '#lib/outcome.ts';
import { m } from '#lib/paraglide/messages.js';
import type { DestinationsPage } from '#lib/server/destinations.ts';

// How Destinations treats what came of its requests, beside what the module
// for a request's outcome does for every page: each action says what
// happened, where the user is, and "gone" only where the server says that
// the destination is. A card's action says it in a toast; a dialog that keeps
// what was typed, below its title. Where an action got no answer, the page
// loads itself again, through `reload`, and says what it now shows. Where the
// sign-in has ended, an action is sent again once the user has signed in
// again, from its card or its dialog, which keeps what was typed.

/** How long a test delivery may take, as the receiver has 30 seconds to answer it, in milliseconds. */
export const testDeliveryLimit = 45_000;

/** How long Destinations' other requests may take, in milliseconds. */
export const requestLimit = 30_000;

/**
 * Loads Destinations again from its action `update`, and gives what it now
 * shows, or nothing where that failed too, and the page then shows what it
 * showed.
 */
export type Reload = () => Promise<DestinationsPage | undefined>;

/** A refusal of an action of Destinations', other than at a form's fields. */
export type Refused = Extract<Outcome<unknown, DestinationRefusal>, { kind: 'refusal' }>;

/** The text of a field of a form that a page sends, trimmed, as the action reads it, or '' where there is none. */
export function fieldOf(form: FormData, name: string): string {
	const value = form.get(name);
	return typeof value === 'string' ? value.trim() : '';
}

/**
 * What a failure says, below the title that says what failed: the
 * destination gone, or refused for the key secret, as the server said; or
 * what every page says of access refused, an unexpected error, with its
 * reference, or no answer.
 */
export function failureText(failure: Failure | Refused): string {
	if (failure.kind !== 'refusal') return messageOf(failure);
	const { gone, keySecret = 'missing' } = failure.data;
	return gone ? m.destination_gone() : keySecretRefusalText(keySecret);
}

/**
 * Treats an outcome of an action of Destinations' in a toast, under the
 * title that says what failed, such as "Warehouse could not be removed.":
 * takes a detour, as where the sign-in has ended, after which the action is
 * sent again, by `repeat`; says that the destination is gone, or why the key
 * secret refused the action, once the page is loaded again; or says why it
 * failed, as every page does.
 */
export async function treatFailure(
	outcome: Common | Refused,
	failed: string,
	reload: Reload,
	repeat?: () => unknown
): Promise<void> {
	if (isDetour(outcome)) {
		await takeDetour(outcome, repeat);
		return;
	}
	if (outcome.kind === 'refusal') await reload();
	if (outcome.kind === 'refusal' && outcome.data.gone) toast(m.destination_gone());
	else toast(failed, { description: failureText(outcome) });
}

/**
 * Treats an action that got no answer: loads the page again, and says what
 * it now shows, through `shown`, under the title that says that the tool did
 * not answer; or, where it can't be loaded either, says that the action
 * failed, under the title given.
 */
export async function reloadAndSay(
	reload: Reload,
	failed: string,
	shown: (page: DestinationsPage) => string
): Promise<void> {
	const page = await reload();
	if (page) toast(m.destinations_reloaded(), { description: shown(page) });
	else toast(failed, { description: messageOf({ kind: 'no answer' }) });
}

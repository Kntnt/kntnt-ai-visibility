// What the pages that a link opens, set-up's and set-password's, share: the
// link, as the tool says what it leads to, and the form that the link lets
// the user send.
import type { SubmitFunction } from '$app/forms';
import {
	isDetour,
	outcomeOfAction,
	sendToAction,
	takeDetour,
	timeLimits,
	treat,
	type Failure
} from '#lib/outcome.ts';

/**
 * The link that the page opens, with the token in its address's fragment,
 * which only the browser sees: what it leads to, once the tool has said, or
 * why the tool could not say, until it is opened again.
 */
export class OpenedLink<Link> {
	/** What the link leads to; undefined until the tool has said. */
	link = $state<Link>();
	/** Why the tool could not say what the link leads to, if it could not. */
	failure = $state<Failure>();

	/** Asks the tool what the link with the token leads to, showing that it is opening it until it has said, or why it could not. */
	async open(token: string): Promise<void> {
		this.failure = undefined;
		const opening = await openLink<Link>(token);
		if (opening && 'link' in opening) this.link = opening.link;
		else if (opening) this.failure = opening.failure;
	}
}

/**
 * Asks the `open` action of the link's page what the link with the token
 * leads to, and gives what it says, or why it could not say: an unexpected
 * error, with its reference, or no answer, as when the connection is lost.
 * Where the tool sends the page elsewhere, it goes there, and gives nothing.
 */
async function openLink<Link>(
	token: string
): Promise<{ link: Link } | { failure: Failure } | undefined> {
	const form = new FormData();
	form.set('token', token);
	const outcome = await sendToAction<{ link: Link }>('?/open', form, timeLimits.openLink);
	if (outcome.kind === 'success') return { link: outcome.data.link };
	if (isDetour(outcome)) {
		await takeDetour(outcome);
		return undefined;
	}
	// The action refuses nothing, so that a refusal is a fault in the tool.
	if (outcome.kind === 'refusal') return { failure: { kind: 'unexpected error' } };
	return { failure: outcome };
}

/**
 * Sends the page's form, as SvelteKit's enhanced form does, or, where that
 * fails, says why in a toast, which begins with what failed, and keeps what
 * was typed.
 */
export function sendingLinkForm(failed: () => string): SubmitFunction {
	return () =>
		async ({ result, update }) => {
			const outcome = outcomeOfAction(result);
			switch (outcome.kind) {
				case 'success':
				case 'refusal':
				case 'redirect':
					return update();
				default:
					return treat(outcome, failed());
			}
		};
}

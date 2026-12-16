import { isDetour, sendToAction, takeDetour, type Failure } from '#lib/outcome.ts';

/** How long the tool may take to say what a link leads to, in milliseconds. */
const openingLimit = 30_000;

/**
 * Asks the `open` action of the link's page what the link with the token
 * leads to, and gives what it says, or why it could not say: an unexpected
 * error, with its reference, or no answer, as when the connection is lost.
 * Where the tool sends the page elsewhere, it goes there, and gives nothing.
 */
export async function openLink<Link>(
	token: string
): Promise<{ link: Link } | { failure: Failure } | undefined> {
	const form = new FormData();
	form.set('token', token);
	const outcome = await sendToAction<{ link: Link }>('?/open', form, openingLimit);
	if (outcome.kind === 'success') return { link: outcome.data.link };
	if (isDetour(outcome)) {
		await takeDetour(outcome);
		return undefined;
	}
	// The action refuses nothing, so that a refusal is a fault in the tool.
	if (outcome.kind === 'refusal') return { failure: { kind: 'unexpected error' } };
	return { failure: outcome };
}

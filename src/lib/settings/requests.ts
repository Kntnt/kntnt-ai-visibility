import { applyAction, deserialize } from '$app/forms';
import { resolve } from '$app/paths';
import type { Edit } from '../../worker/settings/edits.ts';
import type { Review } from '../../worker/settings/review-and-save.ts';
import type { SavedAfterTestCalls } from '../../worker/settings/test-calls.ts';

// The draft's requests to Settings' actions, made from code rather than by a
// form, since the edits are the draft's, not a form's fields.

/** What saving the edits would do, against the settings as they are now. */
export async function reviewDraft(edits: Edit[]): Promise<Review | undefined> {
	const data = await send<{ review: Review }>('review', { edits: JSON.stringify(edits) });
	return data?.review;
}

/** Saves the edits, as the review with the fingerprint confirmed, once their test calls have succeeded. */
export async function saveDraft(
	edits: Edit[],
	fingerprint: string
): Promise<SavedAfterTestCalls | undefined> {
	const data = await send<{ saved: SavedAfterTestCalls }>('save', {
		edits: JSON.stringify(edits),
		fingerprint
	});
	return data?.saved;
}

/**
 * Sends the fields to the action, and gives what it gives. Where the session
 * has ended, the page goes to sign-in, and it gives undefined. Throws where
 * the action fails.
 */
async function send<T extends Record<string, unknown>>(
	action: 'review' | 'save',
	fields: Record<string, string>
): Promise<T | undefined> {
	const body = new FormData();
	for (const [name, value] of Object.entries(fields)) body.set(name, value);
	const response = await fetch(`${resolve('/(tool)/settings')}?/${action}`, {
		method: 'POST',
		body,
		headers: { accept: 'application/json', 'x-sveltekit-action': 'true' }
	});
	const result = deserialize<T, undefined>(await response.text());
	if (result.type === 'success' && result.data) return result.data;
	if (result.type === 'redirect') {
		await applyAction(result);
		return undefined;
	}
	throw new Error(`Settings' action ${action} gave ${result.type}.`);
}

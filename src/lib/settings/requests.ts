import { resolve } from '$app/paths';
import { sendToAction, type Outcome } from '#lib/outcome.ts';
import type { Edit } from './edits.ts';
import type { Review } from '../../worker/settings/review-and-save.ts';
import type { SavedAfterTestCalls } from '../../worker/settings/test-calls.ts';

// The draft's requests to Settings' actions, made from code rather than by a
// form, since the edits are the draft's, not a form's fields. Each gives the
// outcome of the request, which the page treats as `#lib/outcome.ts` says,
// and sends only what it is given, so that it can be made again as it was,
// as once the user has signed in again.

/** How long a review, and the check of the draft, may take before it has no answer: 30 seconds. */
export const reviewLimit = 30_000;

/** How long a save may take before it has no answer: 10 minutes, since it may make test calls and work the hits out again. */
export const saveLimit = 10 * 60_000;

/** What Settings' actions refuse: edits that they can't read. */
type Unreadable = { unreadable: true };

/** What saving the edits would do, against the settings as they are now. */
export function reviewDraft(edits: Edit[]): Promise<Outcome<{ review: Review }, Unreadable>> {
	return send('review', { edits: JSON.stringify(edits) }, reviewLimit);
}

/** Saves the edits, as the review with the fingerprint confirmed, once their test calls have succeeded. */
export function saveDraft(
	edits: Edit[],
	fingerprint: string
): Promise<Outcome<{ saved: SavedAfterTestCalls }, Unreadable>> {
	return send('save', { edits: JSON.stringify(edits), fingerprint }, saveLimit);
}

/**
 * Whether the edits of a save whose answer was lost were saved: a save of
 * them, or another, still under way, which the page asks about again; the
 * edits saved, where the review finds none of their changes left to make; or
 * not saved, with the review as it is now.
 */
export type WasSaved = { underWay: true } | { saved: true } | { saved: false; review: Review };

/** Finds out whether the edits of a save whose answer was lost were saved. */
export function findOutWhetherSaved(edits: Edit[]): Promise<Outcome<WasSaved, Unreadable>> {
	return send('wasSaved', { edits: JSON.stringify(edits) }, reviewLimit);
}

/** Sends the fields to Settings' action, within the time limit, in milliseconds. */
function send<Data, Refusal>(
	action: 'review' | 'save' | 'wasSaved',
	fields: Record<string, string>,
	limit: number
): Promise<Outcome<Data, Refusal>> {
	const form = new FormData();
	for (const [name, value] of Object.entries(fields)) form.set(name, value);
	return sendToAction<Data, Refusal>(`${resolve('/(tool)/settings')}?/${action}`, form, limit);
}

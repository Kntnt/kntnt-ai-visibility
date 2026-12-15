// The digests of what a day's delivery holds, which the revisions are found
// by: one of its daily counts, and one of its answers' hits. Each knows the
// tracked brands, domains and questions by their ids, never by their names,
// so that a rename changes no digest, and sorts what it holds, so that the
// order of the settings changes none either.
import { createHash } from 'node:crypto';
import type { DayDelivery } from './format.ts';

/** The digests of a day's delivery: of its daily counts, and of its answers' hits, or none where it holds no answers. */
export interface Digests {
	counts: string;
	hits: string | null;
}

/** The digests of what the day's delivery holds. */
export function digestsOf({ dailyCounts, answers }: DayDelivery): Digests {
	const counts = dailyCounts.map(
		({ provider, questionId, trackedBrandId, answers, mentions, citations, exposures }) => [
			provider,
			questionId,
			trackedBrandId,
			answers,
			mentions,
			citations,
			exposures
		]
	);
	const hits = answers?.map(({ id, hits }) => [
		id,
		sorted(
			hits.map((hit) =>
				hit.kind === 'mention'
					? [hit.kind, hit.trackedBrandId, hit.nameVariant]
					: [hit.kind, hit.trackedBrandId, hit.domainId, hit.address]
			)
		)
	]);
	return { counts: digest(sorted(counts)), hits: hits ? digest(sorted(hits)) : null };
}

/** The items, each written as JSON, in order. */
function sorted(items: unknown[]): string[] {
	return items.map((item) => JSON.stringify(item)).sort();
}

function digest(items: string[]): string {
	return createHash('sha256').update(JSON.stringify(items)).digest('hex');
}

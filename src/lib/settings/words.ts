import { callsAMonth, type CallsAMonthParts } from '#lib/calls-a-month.ts';
import { formatNumber } from '#lib/format.ts';
import { m } from '#lib/paraglide/messages.js';
import type { Unrecorded } from '../../worker/settings/changes.ts';
import type { Edit, HeldSettings, NotMade } from './edits.ts';

// What Settings says of the settings and of a review of the draft, in the
// reader's language, beside the change records' words, which
// `#lib/change-records.ts` makes.

/** The calls a month that the settings make, with their parts: "About 1,248 calls a month: 24 questions, 3 providers, 4 times a week". */
export function callsAMonthInWords(parts: CallsAMonthParts): string {
	if (parts.timesAWeek === 0) return m.calls_a_month_no_schedule();
	return m.calls_a_month({
		calls: m.calls_a_month_calls({ count: callsAMonth(parts) }),
		questions: m.calls_a_month_questions({ count: parts.activeQuestions }),
		providers: m.calls_a_month_providers({ count: parts.providersSwitchedOn }),
		times: m.calls_a_month_times({ count: parts.timesAWeek })
	});
}

/** The calls a month after a save, beside those before: "About 1,456 calls a month, instead of 1,248". */
export function callsAMonthChanged(before: number, after: number): string {
	return m.review_calls_a_month({
		calls: m.calls_a_month_calls({ count: after }),
		before: formatNumber(before)
	});
}

/**
 * A change that a save makes and records nothing of: `The organisation’s
 * name, from "Example Ltd" to "Example Group"`. A provider is named by the
 * name the interface gives it, of those given, by the settings' name for it.
 */
export function unrecordedInWords(
	change: Unrecorded,
	providers: Record<string, string> = {}
): string {
	switch (change.change) {
		case 'organisation-name':
			return m.unrecorded_organisation_name({ from: change.before, to: change.after });
		case 'time-zone':
			return m.unrecorded_time_zone({ from: change.before, to: change.after });
		case 'order':
			return m.unrecorded_order();
		case 'api-key':
			return m.unrecorded_api_key({
				provider: providers[change.provider] ?? change.provider,
				lastFour: change.lastFour
			});
	}
}

/**
 * An edit that a save leaves out, since it can no longer be made, with its
 * item by the name it had in the settings the draft was made from, such as
 * `A change to the question "Which firm is best?": the question has been
 * archived meanwhile`.
 */
export function notMadeInWords({ edit, because }: NotMade, held: HeldSettings): string {
	const item = itemInWords(edit, held);
	switch (because) {
		case 'removed':
			return m.not_made_removed({ item });
		case 'archived':
			return m.not_made_archived({ item });
		case 'not-archived':
			return m.not_made_not_archived({ item });
	}
}

/** The item an edit is to, by its name in the settings held, such as `the question "Which firm is best?"`. */
function itemInWords(edit: Edit, held: HeldSettings): string {
	const named = <T extends { id: string }>(items: T[], id: string) =>
		items.find((item) => item.id === id);
	switch (edit.edit) {
		case 'organisation':
		case 'add-ending':
		case 'remove-ending':
		case 'schedule':
		case 'order':
			return m.item_settings();
		case 'add-provider':
		case 'provider':
		case 'api-key':
			return m.item_provider({ provider: edit.provider });
		case 'add-grouping':
			return m.item_grouping({ grouping: edit.name });
		case 'grouping':
		case 'remove-grouping':
		case 'add-group': {
			const id = edit.edit === 'add-group' ? edit.grouping : edit.id;
			const grouping = named(held.groupings, id);
			return grouping ? m.item_grouping({ grouping: grouping.name }) : m.item_gone();
		}
		case 'group':
		case 'remove-group': {
			const group = named(
				held.groupings.flatMap((g) => g.groups),
				edit.id
			);
			return group ? m.item_group({ group: group.name }) : m.item_gone();
		}
		case 'add-tracked-brand':
			return m.item_tracked_brand({ brand: edit.name });
		case 'tracked-brand':
		case 'make-own-brand':
		case 'remove-tracked-brand':
		case 'add-name-variant':
		case 'remove-name-variant':
		case 'add-domain': {
			const id = 'trackedBrand' in edit ? edit.trackedBrand : edit.id;
			const brand = named(held.trackedBrands, id);
			return brand ? m.item_tracked_brand({ brand: brand.name }) : m.item_gone();
		}
		case 'domain':
		case 'remove-domain': {
			const domain = named(
				held.trackedBrands.flatMap((b) => b.domains),
				edit.id
			);
			return domain ? m.item_domain({ domain: domain.name }) : m.item_gone();
		}
		case 'add-question':
			return m.item_question({ question: edit.text });
		case 'question':
		case 'correct-question':
		case 'reword-question':
		case 'archive-question':
		case 'bring-back-question': {
			const question = named(held.questions, edit.id);
			return question ? m.item_question({ question: question.text }) : m.item_gone();
		}
	}
}

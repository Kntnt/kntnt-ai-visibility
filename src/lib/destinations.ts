import { field } from '#lib/forms.ts';
import { formatDuration, formatNumber } from '#lib/format.ts';
import { m } from '#lib/paraglide/messages.js';
import type { DestinationValues } from '#lib/server/destinations.ts';
import type { Role } from '#lib/server/installation.ts';
import type { AddressProblem } from '../worker/destinations/address.ts';
import type { DeliveryFailure, SendOutcome } from '../worker/destinations/send.ts';

// What Destinations' page and its actions share: who may connect the
// destinations, the form that adds or changes a destination, why an action
// is refused, and the words of its verdicts and its failures; and how long a
// receiver has to answer, which the sender and the words share.

/** Whether a user of the role connects the destinations, and sees Destinations: an administrator or an integrator, and not an observer. */
export function connectsDestinations(role: Role | undefined): boolean {
	return role === 'administrator' || role === 'integrator';
}

/** How long a receiver has to answer a delivery, in milliseconds. */
export const deliveryTimeout = 30_000;

/** A new destination's first day, as chosen: today, a day of one's choice, or the first day with an answer. */
export type FirstDayChoice = 'today' | 'chosen' | 'first-answer';

/** The fields of the form that adds or changes a destination, as sent, so that the page can show them again. */
export interface DestinationForm {
	name: string;
	address: string;
	firstDay: FirstDayChoice;
	/** The day of one's choice, as `YYYY-MM-DD`, or as typed. */
	day: string;
	answers: boolean;
	revisions: 'send' | 'keep';
}

/**
 * The form that adds or changes a destination, as sent, with its texts
 * trimmed, as the action reads it, and the page too, to tell whether a form
 * whose answer was lost was saved.
 */
export function readDestinationForm(data: FormData): DestinationForm {
	const firstDay = field(data, 'firstDay');
	return {
		name: field(data, 'name').trim(),
		address: field(data, 'address').trim(),
		firstDay: firstDay === 'chosen' || firstDay === 'first-answer' ? firstDay : 'today',
		day: field(data, 'day').trim(),
		answers: field(data, 'answers') === 'on',
		revisions: field(data, 'revisions') === 'keep' ? 'keep' : 'send'
	};
}

/** What the form saves of a destination, as the tool keeps it. */
export function valuesOfDestinationForm(form: DestinationForm): DestinationValues {
	return {
		name: form.name,
		address: form.address,
		getsAnswers: form.answers,
		getsRevisions: form.revisions === 'send'
	};
}

/** The form of a destination to add: its first day today, with the answers and the revisions. */
export const newDestination: DestinationForm = {
	name: '',
	address: '',
	firstDay: 'today',
	day: '',
	answers: true,
	revisions: 'send'
};

/** The errors at the fields of the form that adds or changes a destination. */
export type DestinationErrors = Partial<Record<'name' | 'address' | 'day', string>>;

/** A secret that the page shows: one asked for, a new one, or that of a destination just added. */
export interface ShownSecret {
	kind: 'shown' | 'new' | 'added';
	name: string;
	secret: string;
}

/**
 * Why an action of Destinations was refused for the key secret: none is set,
 * or it isn't the one that the destination's secret was stored with, as after
 * it was changed. Either is for whoever runs the server.
 */
export type KeySecretRefusal = 'missing' | 'changed';

/**
 * What an action of Destinations gives where it refuses, beside the errors
 * at a form's fields: the destination is gone, since someone else has
 * removed it, or the key secret refused it.
 */
export interface DestinationRefusal {
	gone?: boolean;
	keySecret?: KeySecretRefusal;
}

/** What a refusal for the key secret says. */
export function keySecretRefusalText(refusal: KeySecretRefusal): string {
	return refusal === 'missing'
		? m.destination_key_secret_missing()
		: m.destination_key_secret_changed();
}

/** Why an address is refused, as its field says. */
export function addressProblemText(problem: AddressProblem): string {
	switch (problem) {
		case 'not an address':
			return m.destination_error_not_an_address();
		case 'not https':
			return m.destination_error_not_https();
		case 'credentials':
			return m.destination_error_credentials();
		case 'not found':
			return m.destination_error_not_found();
		case 'private':
			return m.destination_error_private();
	}
}

/**
 * What a test delivery came to: the receiver's status, or the network's
 * error, and how long it took, never what the receiver answered.
 */
export function testDeliveryText(sent: SendOutcome): string {
	if (!sent.delivered) return deliveryErrorText(sent.failure, { took: sent.took });
	return m.test_delivery_taken({ status: sent.status, time: formatDuration(sent.took) });
}

/**
 * Why a delivery failed: the receiver's status, or the network's error,
 * never what the receiver answered; or that its secret can't be read, or its
 * address no longer passes the check. Said of a destination's latest
 * delivery, or of a test delivery, with how long it took, where it was sent.
 */
export function deliveryErrorText(failure: DeliveryFailure, test?: { took: number }): string {
	const time = test && formatDuration(test.took);
	switch (failure.failure) {
		case 'status': {
			const { status } = failure;
			return time === undefined
				? m.delivery_error_status({ status })
				: m.test_delivery_refused({ status, time });
		}
		case 'timeout': {
			const seconds = formatNumber(deliveryTimeout / 1000);
			return test ? m.test_delivery_timeout({ seconds }) : m.delivery_error_timeout({ seconds });
		}
		case 'network': {
			const { error } = failure;
			return time === undefined
				? m.delivery_error_network({ error })
				: m.test_delivery_network({ error, time });
		}
		case 'secret':
			return test ? m.test_delivery_secret() : m.delivery_error_secret();
		case 'address': {
			const problem = addressProblemText(failure.problem);
			return test ? m.test_delivery_address({ problem }) : m.delivery_error_address({ problem });
		}
	}
}

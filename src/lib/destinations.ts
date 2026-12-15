import { formatDuration } from '#lib/format.ts';
import { m } from '#lib/paraglide/messages.js';
import type { AddressProblem } from '../worker/destinations/address.ts';
import type { DeliveryFailure, SendOutcome } from '../worker/destinations/send.ts';

// What Destinations' page and its actions share: the form that adds or
// changes a destination, and the words of its verdicts and its failures; and
// how long a receiver has to answer, which the sender and the words share.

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
	const time = formatDuration(sent.took);
	if (sent.delivered) return m.test_delivery_taken({ status: sent.status, time });
	const { failure } = sent;
	switch (failure.failure) {
		case 'status':
			return m.test_delivery_refused({ status: failure.status, time });
		case 'timeout':
			return m.test_delivery_timeout();
		case 'network':
			return m.test_delivery_network({ error: failure.error, time });
		case 'secret':
			return m.test_delivery_secret();
		case 'address':
			return m.test_delivery_address({ problem: addressProblemText(failure.problem) });
	}
}

/**
 * Why a destination's latest delivery failed: the receiver's status, or the
 * network's error, never what the receiver answered; or that its secret can't
 * be read, or its address no longer passes the check.
 */
export function deliveryErrorText(failure: DeliveryFailure): string {
	switch (failure.failure) {
		case 'status':
			return m.delivery_error_status({ status: failure.status });
		case 'timeout':
			return m.delivery_error_timeout();
		case 'network':
			return m.delivery_error_network({ error: failure.error });
		case 'secret':
			return m.delivery_error_secret();
		case 'address':
			return m.delivery_error_address({ problem: addressProblemText(failure.problem) });
	}
}

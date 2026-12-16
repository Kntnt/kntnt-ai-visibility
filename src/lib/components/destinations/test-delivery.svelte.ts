import { testDeliveryText } from '#lib/destinations.ts';
import { isDetour, messageOf, type Outcome } from '#lib/outcome.ts';
import { m } from '#lib/paraglide/messages.js';
import type { SendOutcome } from '../../../worker/destinations/send.ts';

/** What the action that sends a test delivery gives, which a form's result holds as a record. */
export type Tested = { tested: { sent: SendOutcome } };

/**
 * A destination's test delivery, as its card and the dialog that changes it
 * show it: whether one is being sent, which its button says, and what the
 * latest came to, which the line below it says: what the receiver answered,
 * or why it couldn't be sent.
 */
export class TestDelivery {
	/** Whether one is being sent. */
	sending = $state(false);
	/** What the latest came to, as the line below the button says it; nothing before one has been sent, or while one is. */
	text = $state('');

	/** Starts sending one, which clears what the latest came to. */
	start(): void {
		this.sending = true;
		this.text = '';
	}

	/**
	 * Ends sending one, with what came of the request: what the receiver
	 * answered; that the tool can't tell whether it was sent, where the tool
	 * did not answer; or why it couldn't be sent. A refusal, as where the
	 * destination is gone, and a detour, which the card or the dialog treats,
	 * say nothing here.
	 */
	end(outcome: Outcome<Tested, unknown>): void {
		this.sending = false;
		if (outcome.kind === 'success') this.text = testDeliveryText(outcome.data.tested.sent);
		else if (outcome.kind === 'no answer') this.text = m.test_delivery_no_answer();
		else if (outcome.kind === 'refusal' || isDetour(outcome)) this.text = '';
		else this.text = `${m.test_delivery_failed()} ${messageOf(outcome)}`;
	}

	/** Clears what the latest came to. */
	clear(): void {
		this.text = '';
	}

	/** What its button says. */
	get label(): string {
		return this.sending ? m.test_delivery_sending() : m.send_test_delivery();
	}
}

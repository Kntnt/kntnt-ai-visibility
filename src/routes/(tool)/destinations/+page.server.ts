import { fail } from '@sveltejs/kit';
import { administratorOrIntegrator } from '#lib/server/access.ts';
import { database, keySource } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import {
	addDestination,
	changeDestination,
	firstDaysOf,
	listDestinations,
	makeNewSecret,
	removeDestination,
	secretOf,
	sendEverythingAgain,
	sendTestDelivery,
	switchDestination,
	type Acting,
	type DestinationsPage,
	type DestinationValues,
	type FirstDays
} from '#lib/server/destinations.ts';
import { field } from '#lib/server/forms.ts';
import { version } from '#lib/server/release.ts';
import {
	addressProblemText,
	type DestinationErrors,
	type DestinationForm,
	type DestinationRefusal,
	type ShownSecret
} from '#lib/destinations.ts';
import { isDay } from '#lib/days.ts';
import { formatDate } from '#lib/format.ts';
import { m } from '#lib/paraglide/messages.js';
import { allowsPrivateDestinations, checkAddress } from '../../../worker/destinations/address.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Destinations, for administrators and integrators: the destinations, which
 * the page adds, changes, switches off and on, tests, sends everything again
 * from a day and removes, each at once, outside Settings' draft, and makes no change record of; and each
 * destination's secret, which it shows only when asked for. An observer gets
 * 403 from the page and from each of its actions. Where an action got no
 * answer, the page asks for itself again from its action `update`. It links
 * to the guide to writing a receiver of the release that runs, whose version
 * it gives.
 */
export const load: PageServerLoad = async ({ locals }) => {
	const { organisation } = administratorOrIntegrator(locals);
	return { ...(await destinationsPage(organisation.id)), version };
};

/** What Destinations shows, as it is now. */
async function destinationsPage(organisationId: string): Promise<DestinationsPage> {
	const db = database();
	const { secret } = keySource();
	return {
		destinations: await listDestinations(db, organisationId, secret, now()),
		firstDays: await firstDaysOf(db, organisationId, now()),
		keySecret: secret !== undefined
	};
}

/** A refusal of the destination's, as an action gives it: gone, or refused for the key secret. */
const refused = (status: 404 | 409, refusal: DestinationRefusal) => fail(status, refusal);
const gone = () => refused(404, { gone: true });

export const actions: Actions = {
	/**
	 * An update of the page: what it shows, as it is now, which the page asks
	 * for where an action got no answer, so that it can say what it now
	 * shows. Unlike loading the page again, it lets the page keep what it
	 * shows where it fails too.
	 */
	update: ({ locals }) => {
		const { organisation } = administratorOrIntegrator(locals);
		return destinationsPage(organisation.id);
	},

	/**
	 * Adds a destination, switched on, with a secret that the tool makes,
	 * which the page then shows. Its address is checked, and its first day
	 * chosen. Refused where no key secret is set, which would seal the secret.
	 */
	add: async ({ locals, request }) => {
		const acting = actingOn(locals);
		const { secret: keySecret } = keySource();
		if (keySecret === undefined) return refused(409, { keySecret: 'missing' });
		const form = readForm(await request.formData());
		const firstDays = await firstDaysOf(database(), acting.organisationId, acting.at);
		const errors = await check(form);
		const firstDay = chosenFirstDay(form, firstDays);
		if ('error' in firstDay) errors.day = firstDay.error;
		if (Object.keys(errors).length > 0 || 'error' in firstDay) {
			return fail(400, { adding: { values: form, errors } });
		}

		const added = await addDestination(database(), {
			...acting,
			values: valuesOf(form),
			firstDay: firstDay.day,
			keySecret
		});
		if (added.status === 'name in use') {
			const errors: DestinationErrors = { name: m.destination_error_name_in_use() };
			return fail(400, { adding: { values: form, errors } });
		}
		const shown: ShownSecret = { kind: 'added', name: form.name, secret: added.secret };
		return { shown };
	},

	/** Changes a destination's name, address and choices, which keeps its progress. */
	change: async ({ locals, request }) => {
		const acting = actingOn(locals);
		const data = await request.formData();
		const id = field(data, 'destination');
		const form = readForm(data);
		const errors = await check(form);
		if (Object.keys(errors).length > 0)
			return fail(400, { changing: { id, values: form, errors } });

		const changed = await changeDestination(database(), {
			...acting,
			id,
			values: valuesOf(form)
		});
		if (changed === 'gone') return gone();
		if (changed === 'name in use') {
			const errors: DestinationErrors = { name: m.destination_error_name_in_use() };
			return fail(400, { changing: { id, values: form, errors } });
		}
		return { saved: form.name };
	},

	/** Switches a destination on, so that it goes on where it stopped, or off, so that it waits. */
	switch: async ({ locals, request }) => {
		const acting = actingOn(locals);
		const data = await request.formData();
		const on = field(data, 'on') === 'true';
		const switched = await switchDestination(database(), {
			...acting,
			id: field(data, 'destination'),
			on
		});
		if (switched === 'gone') return gone();
		return { switched: on };
	},

	/**
	 * Sends everything to a destination again from a day, which sets its
	 * progress back to the day, no earlier than the first day with an answer
	 * and no later than its next day, so that nothing is skipped.
	 */
	sendAgain: async ({ locals, request }) => {
		const acting = actingOn(locals);
		const data = await request.formData();
		const from = field(data, 'day').trim();
		const dayRefused = (error: string) => fail(400, { sendingAgain: { error } });
		if (!isDay(from)) return dayRefused(m.destination_error_first_day());
		const sent = await sendEverythingAgain(database(), {
			...acting,
			id: field(data, 'destination'),
			from
		});
		switch (sent.status) {
			case 'gone':
				return gone();
			case 'too early':
				return dayRefused(m.destination_error_first_day_early({ day: formatDate(sent.earliest) }));
			case 'too late':
				return dayRefused(m.send_again_error_late({ day: formatDate(sent.latest) }));
			case 'set back':
				return { sentAgain: from };
		}
	},

	/** Removes a destination, after the page has asked. */
	remove: async ({ locals, request }) => {
		const { organisation } = administratorOrIntegrator(locals);
		const removed = await removeDestination(database(), {
			organisationId: organisation.id,
			id: field(await request.formData(), 'destination')
		});
		if (removed === 'gone') return gone();
		return { removed: true };
	},

	/** Shows a destination's secret, where it can be read. */
	secret: async ({ locals, request }) => {
		const { organisation } = administratorOrIntegrator(locals);
		const data = await request.formData();
		const found = await secretOf(database(), {
			organisationId: organisation.id,
			id: field(data, 'destination'),
			keySecret: keySource().secret
		});
		if (found.status === 'gone') return gone();
		if (found.status === 'unreadable') {
			return refused(409, { keySecret: keySource().secret === undefined ? 'missing' : 'changed' });
		}
		const shown: ShownSecret = { kind: 'shown', name: field(data, 'name'), secret: found.secret };
		return { shown };
	},

	/** Makes a destination a new secret, which replaces the old one at once, and shows it. */
	newSecret: async ({ locals, request }) => {
		const acting = actingOn(locals);
		const { secret: keySecret } = keySource();
		if (keySecret === undefined) return refused(409, { keySecret: 'missing' });
		const data = await request.formData();
		const made = await makeNewSecret(database(), {
			...acting,
			id: field(data, 'destination'),
			keySecret
		});
		if (made.status === 'gone') return gone();
		const shown: ShownSecret = { kind: 'new', name: field(data, 'name'), secret: made.secret };
		return { shown };
	},

	/**
	 * Sends a destination a test delivery, to its address as saved, or to the
	 * address entered, where one is sent, and with its secret as saved, and
	 * gives what it came to. Saving needs no test that succeeds.
	 */
	test: async ({ locals, request }) => {
		const { organisation } = administratorOrIntegrator(locals);
		const data = await request.formData();
		const id = field(data, 'destination');
		const address = data.has('address') ? field(data, 'address') : undefined;
		const sent = await sendTestDelivery(database(), {
			organisationId: organisation.id,
			id,
			address,
			keySecret: keySource().secret,
			allowPrivate: allowsPrivateDestinations(process.env)
		});
		if (sent === 'gone') return gone();
		return { tested: { id, sent } };
	}
};

const now = () => new Date(systemClock.now());

/** Who acts on the destinations of their organisation's, an administrator or an integrator, now. */
function actingOn(locals: App.Locals): Acting {
	const { organisation, user } = administratorOrIntegrator(locals);
	return { organisationId: organisation.id, by: { id: user.id, name: user.name }, at: now() };
}

/** The form that adds or changes a destination, as sent. */
function readForm(data: FormData): DestinationForm {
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

/** The errors at the fields of the name and the address, whose host is resolved to check it. */
async function check(form: DestinationForm): Promise<DestinationErrors> {
	const errors: DestinationErrors = {};
	if (!form.name) errors.name = m.destination_error_name();
	const checked = await checkAddress(form.address, {
		allowPrivate: allowsPrivateDestinations(process.env)
	});
	if (!checked.passes) errors.address = addressProblemText(checked.problem);
	return errors;
}

/**
 * The first day chosen: today, the first day with an answer, or a day of
 * one's choice, no earlier than the first day with an answer, or than today
 * where there is none yet.
 */
function chosenFirstDay(
	form: DestinationForm,
	{ today, firstAnswer }: FirstDays
): { day: string } | { error: string } {
	if (form.firstDay === 'today') return { day: today };
	if (form.firstDay === 'first-answer') return { day: firstAnswer ?? today };
	if (!isDay(form.day)) return { error: m.destination_error_first_day() };
	if (firstAnswer !== null && form.day < firstAnswer) {
		return { error: m.destination_error_first_day_early({ day: formatDate(firstAnswer) }) };
	}
	if (firstAnswer === null && form.day < today)
		return { error: m.destination_error_first_day_past() };
	return { day: form.day };
}

function valuesOf(form: DestinationForm): DestinationValues {
	return {
		name: form.name,
		address: form.address,
		getsAnswers: form.answers,
		getsRevisions: form.revisions === 'send'
	};
}

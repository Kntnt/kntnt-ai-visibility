import { fileURLToPath } from 'node:url';
import { hashPassword } from 'better-auth/crypto';
import { PgBoss } from 'pg-boss';
import { makeLink, setUpLinkLifetime } from '#lib/server/links.ts';
import { createLog } from '#lib/server/log.ts';
import { setUp } from '#lib/server/set-up.ts';
import { attemptTimeout } from '../../src/worker/calls.ts';
import { importSettings } from '../../src/worker/commands/import.ts';
import { providers } from '../../src/worker/providers.ts';
import { addOrganisation, type TestDatabase } from '../database.ts';
import { fillDestinations } from './destinations.ts';
import { fillDraft } from './draft.ts';
import { fillMeasurement } from './measurement.ts';
import { fillProviders } from './providers.ts';
import { fillCorrections } from './settings-corrections.ts';
import { fillDomains } from './settings-domains.ts';
import { fillGroupings } from './settings-groupings.ts';
import { fillQuestions } from './settings-questions.ts';
import { fillTrackedBrands } from './settings-tracked-brands.ts';
import { fillTooLargeForExcel } from './too-large-for-excel.ts';

type Fill = (database: Pick<TestDatabase, 'url' | 'db'>) => Promise<void>;

/** The administrator of the `administrator` template, who signs in with this email and password. */
export const administrator = {
	name: 'Ada Lovelace',
	email: 'ada@example.com',
	password: 'a password long enough'
};

/**
 * Imports `settings.example.toml` with the real import, on 5 January 2026:
 * the example organisation, Example Ltd, with no runs since.
 */
const importExample: Fill = (database) =>
	importSettings(
		{
			db: database.db,
			// The import sends no jobs, so the job queue is never started.
			boss: new PgBoss(database.url),
			clock: { now: () => Date.parse('2026-01-05T09:30:00Z') },
			providers,
			keys: { env: {}, secret: undefined },
			attemptTimeout,
			allowPrivateDestinations: true,
			log: createLog({ write: () => {} }),
			print: () => {},
			// The import writes no file.
			write: () => Promise.resolve(),
			toTerminal: false
		},
		[fileURLToPath(new URL('../../settings.example.toml', import.meta.url))]
	);

/** Imports the example organisation, and sets it up with one administrator, `administrator`. */
const importExampleWithAdministrator: Fill = async (database) => {
	await importExample(database);
	await setUpAdministrator(database);
};

/**
 * Sets the tool up through a set-up link, as its first administrator does,
 * with `administrator`, making the organisation given where no import has.
 */
async function setUpAdministrator(
	{ db }: Pick<TestDatabase, 'db'>,
	organisation?: { name: string; timeZone: string }
): Promise<void> {
	const now = new Date();
	const token = await makeLink(db, { purpose: 'set-up', now, lifetime: setUpLinkLifetime });
	await setUp(db, now, {
		token,
		name: administrator.name,
		email: administrator.email,
		passwordHash: await hashPassword(administrator.password),
		organisation
	});
}

/**
 * The databases that a browser test can start from, besides `migrated`, by
 * name: each fills a copy of the migrated database, once per run, in the
 * global set-up. A test file names its template at its top, with
 * `test.use({ template })`. The files that use a template share one copy of
 * it in each worker, so a file whose tests change much, such as by setting
 * the tool up, has a template of its own.
 */
export const templates = {
	/**
	 * An installation with one organisation and no users: the example
	 * organisation, imported on 5 January 2026, with no runs since, so that
	 * `/health` finds its scheduled run missing, and the worker idle.
	 */
	example: importExample,
	/** An installation with nothing in it, as `migrated`, for the tests that set it up. */
	'set-up': async () => {},
	/** The example organisation, imported, with no users, for the tests that set it up. */
	'set-up-after-import': importExample,
	/**
	 * The example organisation, imported, and set up through a set-up link
	 * with one administrator, `administrator`.
	 */
	administrator: importExampleWithAdministrator,
	/**
	 * As `administrator`, for the tests that add users and choose passwords,
	 * which would disturb the tests of other files.
	 */
	users: importExampleWithAdministrator,
	/**
	 * As `administrator`, for the tests of Status, which store runs, calls
	 * and answers of their own, relative to when they run.
	 */
	status: importExampleWithAdministrator,
	/**
	 * As `administrator`, for the tests of Status's change records, which
	 * replace the import's with their own.
	 */
	'change-records': importExampleWithAdministrator,
	/**
	 * As `administrator`, for the tests of starting a run by hand in Status,
	 * whose runs the worker makes, as the tests of other files expect none.
	 */
	'run-by-hand': importExampleWithAdministrator,
	/**
	 * As `administrator`, for the tests of the security headers and cookies
	 * behind Caddy, whose sign-ins all come from Caddy's address, which
	 * Better Auth's rate limiting counts together: apart from sign-in's tests
	 * behind Caddy, which use up its limit.
	 */
	'security-behind-caddy': importExampleWithAdministrator,
	/**
	 * As `administrator`, with a few answers that `draft.ts` describes, for
	 * the tests of changing the settings in Settings, which save them.
	 */
	'settings-draft': async (database) => {
		await importExampleWithAdministrator(database);
		await fillDraft(database);
	},
	/**
	 * As `administrator`, with no measurement start and a few answers that
	 * `settings-tracked-brands.ts` describes, for the tests of the Tracked
	 * brands section of Settings, which save tracked brands.
	 */
	'settings-tracked-brands': async (database) => {
		await importExampleWithAdministrator(database);
		await fillTrackedBrands(database);
	},
	/**
	 * As `administrator`, with a few answers whose source references point to
	 * the tracked brands' domains, which `settings-domains.ts` describes, for
	 * the tests of the domains in Settings, which save domains.
	 */
	'settings-domains': async (database) => {
		await importExampleWithAdministrator(database);
		await fillDomains(database);
	},
	/**
	 * Example Ltd, made by the set-up page, with one administrator,
	 * `administrator`, a schedule, and Claude alone, which `providers.ts`
	 * describes, for the tests of the providers in Settings, which save them.
	 */
	providers: async (database) => {
		await setUpAdministrator(database, { name: 'Example Ltd', timeZone: 'Europe/London' });
		await fillProviders(database);
	},
	/** As `providers`, for the tests of the API keys entered in Settings, which save them. */
	'api-keys': async (database) => {
		await setUpAdministrator(database, { name: 'Example Ltd', timeZone: 'Europe/London' });
		await fillProviders(database);
	},
	/**
	 * As `administrator`, with no measurement start, and a fifth question,
	 * archived, with answers, which `settings-questions.ts` describes, for the
	 * tests of the Questions section of Settings, which save questions.
	 */
	'settings-questions': async (database) => {
		await importExampleWithAdministrator(database);
		await fillQuestions(database);
	},
	/**
	 * As `administrator`, with no measurement start, and answers to two of the
	 * questions, which `settings-corrections.ts` describes, for the tests of
	 * changing a question's text in Settings, which save questions.
	 */
	'settings-corrections': async (database) => {
		await importExampleWithAdministrator(database);
		await fillCorrections(database);
	},
	/**
	 * As `administrator`, with no measurement start, and a few answers, which
	 * `settings-groupings.ts` describes, for the tests of the groupings in
	 * Settings, and of the questions put in their groups, which save them.
	 */
	'settings-groupings': async (database) => {
		await importExampleWithAdministrator(database);
		await fillGroupings(database);
	},
	/**
	 * The measurement that `measurement.ts` describes, with answers over two
	 * years, set up through a set-up link with one administrator,
	 * `administrator`.
	 */
	measurement: async (database) => {
		await fillMeasurement(database);
		await setUpAdministrator(database);
	},
	/**
	 * An organisation made by the set-up page, Example Ltd in London, with no
	 * other settings, as `link` leaves an installation, and one
	 * administrator, `administrator`, for the tests of the Overview's note,
	 * which fill the settings in.
	 */
	'no-settings': async (database) => {
		await setUpAdministrator(database, { name: 'Example Ltd', timeZone: 'Europe/London' });
	},
	/**
	 * As `administrator`, with a few answers and no destination, which
	 * `destinations.ts` describes, for the tests of Destinations, which add
	 * destinations.
	 */
	destinations: async (database) => {
		await importExampleWithAdministrator(database);
		await fillDestinations(database);
	},
	/**
	 * As `administrator`, with no measurement start, and so many long answers
	 * on a day, which `too-large-for-excel.ts` describes, that a file of them
	 * in Excel would take more of the server's memory than the tool allows,
	 * for the test of the Download menu's refusal of it.
	 */
	'too-large-for-excel': async (database) => {
		await importExampleWithAdministrator(database);
		await fillTooLargeForExcel(database);
	},
	/**
	 * An installation from before 0.3.0 that holds two organisations, with no
	 * settings and no users.
	 */
	'several-organisations': async ({ db }) => {
		await addOrganisation(db, 'example');
		await addOrganisation(db, 'demo');
	}
} satisfies Record<string, Fill>;

/** The name of a database that a browser test can start from. */
export type Template = 'migrated' | keyof typeof templates;

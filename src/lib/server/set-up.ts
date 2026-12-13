import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import type { Database } from './db/index.ts';
import { account, member, organisation, user } from './db/schema.ts';
import { readInstallation } from './installation.ts';
import { findWorkingLink, useLink } from './links.ts';

/** What the set-up page learns from a set-up link before it asks for anything. */
export type SetUpLink =
	| {
			status: 'valid';
			/** The organisation an import has made, which the page then asks nothing about. */
			organisation?: { name: string };
	  }
	| { status: 'invalid' };

/**
 * Whether a set-up link works at the time: it is the latest that `link`
 * printed, it has not been used or expired, and the installation still has
 * no administrator.
 */
export async function openSetUpLink(db: Database, token: string, now: Date): Promise<SetUpLink> {
	const installation = await readInstallation(db);
	if (installation.state !== 'no administrator') return { status: 'invalid' };
	if (!(await findWorkingLink(db, 'set-up', token, now))) return { status: 'invalid' };
	const held = installation.organisation;
	return held ? { status: 'valid', organisation: { name: held.name } } : { status: 'valid' };
}

export interface SetUpRequest {
	/** The token of the set-up link. */
	token: string;
	name: string;
	email: string;
	/** The password, hashed by Better Auth's own hasher, so that Better Auth can check it. */
	passwordHash: string;
	/** The organisation to create, where no import has made one. */
	organisation?: { name: string; timeZone: string };
}

export type SetUpResult =
	| { status: 'done' }
	| { status: 'invalid link' }
	| { status: 'organisation needed' }
	| { status: 'email in use' };

/**
 * Sets the tool up through a set-up link: creates the first administrator,
 * a user of Better Auth's with a password, a member of the organisation; and
 * the organisation too, where no import has made one. Uses the link, so that
 * it works no more, and changes nothing unless all of it succeeds.
 *
 * Better Auth's sign-up is switched off, and it offers no other way to create
 * a user on the server without its admin plugin, so the set-up writes the user
 * and its credential account into Better Auth's tables itself, as its sign-up
 * would: the email in lower case, and the account with the provider id
 * `credential` and the user's id as its account id.
 *
 * An organisation made here has a slug made from its name, the endings
 * `["s"]`, no measurement start, and no schedule, providers, brands or
 * questions, so the worker plans no runs for it until an import gives it some.
 */
export async function setUp(db: Database, now: Date, request: SetUpRequest): Promise<SetUpResult> {
	return db.transaction(async (tx) => {
		// As the import does, so that the two cannot both create the organisation.
		await tx.execute(sql`lock table ${organisation} in share row exclusive mode`);
		const installation = await readInstallation(tx);
		if (installation.state !== 'no administrator') return { status: 'invalid link' };
		const found = await findWorkingLink(tx, 'set-up', request.token, now);
		if (!found) return { status: 'invalid link' };

		let organisationId = installation.organisation?.id;
		if (!organisationId) {
			if (!request.organisation) return { status: 'organisation needed' };
			organisationId = randomUUID();
			await tx.insert(organisation).values({
				id: organisationId,
				name: request.organisation.name,
				slug: slugOf(request.organisation.name),
				timeZone: request.organisation.timeZone,
				createdAt: now
			});
		}

		const email = request.email.toLowerCase();
		const [inUse] = await tx.select({ id: user.id }).from(user).where(eq(user.email, email));
		if (inUse) return { status: 'email in use' };

		const userId = randomUUID();
		await tx.insert(user).values({
			id: userId,
			name: request.name,
			email,
			emailVerified: false,
			createdAt: now,
			updatedAt: now
		});
		await tx.insert(account).values({
			id: randomUUID(),
			accountId: userId,
			providerId: 'credential',
			userId,
			password: request.passwordHash,
			createdAt: now,
			updatedAt: now
		});
		await tx.insert(member).values({
			id: randomUUID(),
			organizationId: organisationId,
			userId,
			role: 'administrator',
			createdAt: now
		});
		await useLink(tx, found.id, now);
		return { status: 'done' };
	});
}

/**
 * A slug made from an organisation's name, as a settings file writes one:
 * lower-case letters and digits, with single hyphens between them, such as
 * `example-ltd` for Example Ltd. Letters with marks lose them.
 */
function slugOf(name: string): string {
	const slug = name
		.normalize('NFKD')
		.replaceAll(/\p{M}/gu, '')
		.toLowerCase()
		.replaceAll(/[^a-z0-9]+/g, '-')
		.replaceAll(/^-|-$/g, '');
	return slug || 'organisation';
}

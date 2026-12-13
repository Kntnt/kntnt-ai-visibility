import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { Database, Executor } from './db/index.ts';
import { account, member, session, user } from './db/schema.ts';
import type { Role } from './installation.ts';
import { findWorkingLink, makeLinkIn, passwordLinkLifetimes, useLink } from './links.ts';

// The users of the organisation, and the password links with which each
// chooses a password, since the tool sends no email.
//
// Better Auth's sign-up is switched off, and it offers no other way to create
// a user on the server without its admin plugin, whose roles would overlap
// with the member's role. So the tool writes the user and their credential
// account into Better Auth's tables itself, as its sign-up would: the email in
// lower case, and the account with the provider id `credential` and the
// user's id as its account id, holding the password as Better Auth's own
// hasher hashed it. A user with no such account awaits a password, and cannot
// sign in until they choose one.

/** A user of the organisation, as Settings lists them. */
export interface User {
	id: string;
	name: string;
	email: string;
	role: Role;
	/** Whether they have yet to choose a password, with the link they were given. */
	awaitingPassword: boolean;
}

/** The users of the organisation, by name. */
export async function listUsers(db: Executor, organisationId: string): Promise<User[]> {
	const rows = await db
		.select({
			id: user.id,
			name: user.name,
			email: user.email,
			role: member.role,
			password: account.password
		})
		.from(user)
		.innerJoin(member, membershipOf(user.id, organisationId))
		.leftJoin(account, credentialAccountOf(user.id))
		.orderBy(asc(user.name), asc(user.email));
	return rows.map(({ password, role, ...row }) => ({
		...row,
		role: role as Role,
		awaitingPassword: !password
	}));
}

/** What a user is made with. */
export interface NewUser {
	organisationId: string;
	name: string;
	email: string;
	role: Role;
	/** The password, hashed by Better Auth's own hasher; with none, the user awaits a password. */
	passwordHash?: string;
}

/**
 * Makes a user, a member of the organisation with the role, in the caller's
 * transaction, unless a user has the email already, in any case.
 */
export async function createUser(
	tx: Executor,
	now: Date,
	{ organisationId, name, email, role, passwordHash }: NewUser
): Promise<{ status: 'created'; id: string } | { status: 'email in use' }> {
	const [created] = await tx
		.insert(user)
		.values({
			id: randomUUID(),
			name,
			email: email.toLowerCase(),
			emailVerified: false,
			createdAt: now,
			updatedAt: now
		})
		.onConflictDoNothing({ target: user.email })
		.returning({ id: user.id });
	if (!created) return { status: 'email in use' };

	if (passwordHash) await setPasswordOf(tx, now, created.id, passwordHash);
	await tx.insert(member).values({
		id: randomUUID(),
		organizationId: organisationId,
		userId: created.id,
		role,
		createdAt: now
	});
	return { status: 'created', id: created.id };
}

/**
 * Adds a user, as an administrator does in Settings: a member of the
 * organisation with the role, who awaits a password. Gives the token of the
 * password link with which they choose one, which works once, for 7 days.
 */
export async function addUser(
	db: Database,
	now: Date,
	newUser: Omit<NewUser, 'passwordHash'>
): Promise<{ status: 'added'; id: string; token: string } | { status: 'email in use' }> {
	return db.transaction(async (tx) => {
		const created = await createUser(tx, now, newUser);
		if (created.status !== 'created') return created;
		const token = await makeLinkIn(tx, {
			purpose: 'password',
			userId: created.id,
			now,
			lifetime: passwordLinkLifetimes.settings
		});
		return { status: 'added', id: created.id, token };
	});
}

/**
 * Gives a user of the organisation a new password link, as an administrator
 * does in Settings, which works once, for 7 days, and voids the user's earlier
 * links. Gives their name and the link's token, or nothing where the
 * organisation has no such user, as when they have been removed.
 */
export async function givePasswordLink(
	db: Database,
	now: Date,
	{ organisationId, userId }: { organisationId: string; userId: string }
): Promise<{ name: string; token: string } | undefined> {
	return db.transaction(async (tx) => {
		const [found] = await tx
			.select({ name: user.name })
			.from(user)
			.innerJoin(member, membershipOf(user.id, organisationId))
			.where(eq(user.id, userId));
		if (!found) return undefined;
		const token = await makeLinkIn(tx, {
			purpose: 'password',
			userId,
			now,
			lifetime: passwordLinkLifetimes.settings
		});
		return { name: found.name, token };
	});
}

/**
 * What changing a user's role or removing them comes to: done, or refused,
 * since the organisation keeps at least one administrator, or since the
 * organisation has no such user, as when they have been removed.
 */
export type UserChange =
	{ status: 'done' } | { status: 'last administrator' } | { status: 'user gone' };

/**
 * Gives a user of the organisation another role, which takes effect at their
 * next request, unless they are its last administrator and the role is not
 * that of an administrator.
 */
export async function changeRole(
	db: Database,
	{ organisationId, userId, role }: { organisationId: string; userId: string; role: Role }
): Promise<UserChange> {
	return db.transaction(async (tx) => {
		const refused = await refusal(tx, organisationId, userId, role === 'administrator');
		if (refused) return refused;
		await tx.update(member).set({ role }).where(membershipOf(userId, organisationId));
		return { status: 'done' };
	});
}

/**
 * Removes a user of the organisation, unless they are its last administrator:
 * deletes the user, and with them their account, sessions, membership and
 * links, so that their next request goes to sign-in and they can sign in no
 * more. Nothing they did is undone.
 */
export async function removeUser(
	db: Database,
	{ organisationId, userId }: { organisationId: string; userId: string }
): Promise<UserChange> {
	return db.transaction(async (tx) => {
		const refused = await refusal(tx, organisationId, userId, false);
		if (refused) return refused;
		// The rest goes with the user, by their foreign keys.
		await tx.delete(user).where(eq(user.id, userId));
		return { status: 'done' };
	});
}

/**
 * Why a user of the organisation can't be changed, if they can't: the
 * organisation has no such user, or the change would leave it with no
 * administrator, since the user is the last and would not stay one.
 *
 * It locks the memberships of the organisation's administrators until the
 * caller's transaction ends, so that two administrators who demote or remove
 * each other at once can't both succeed and leave none.
 */
async function refusal(
	tx: Executor,
	organisationId: string,
	userId: string,
	staysAdministrator: boolean
): Promise<UserChange | undefined> {
	const administrators = await tx
		.select({ userId: member.userId })
		.from(member)
		.where(and(eq(member.organizationId, organisationId), eq(member.role, 'administrator')))
		.for('update');
	const [membership] = await tx
		.select({ id: member.id })
		.from(member)
		.where(membershipOf(userId, organisationId));
	if (!membership) return { status: 'user gone' };
	const isAdministrator = administrators.some((administrator) => administrator.userId === userId);
	if (isAdministrator && !staysAdministrator && administrators.length < 2) {
		return { status: 'last administrator' };
	}
	return undefined;
}

/** The user with the email, in any case, if there is one. */
export async function findUser(
	db: Executor,
	email: string
): Promise<{ id: string; name: string; email: string } | undefined> {
	const [found] = await db
		.select({ id: user.id, name: user.name, email: user.email })
		.from(user)
		.where(eq(user.email, email.toLowerCase()));
	return found;
}

/** What the set-password page learns from a password link before it asks for anything. */
export type PasswordLink =
	| {
			status: 'valid';
			/** The email of the user who chooses a password with it. */
			email: string;
			expiresAt: Date;
	  }
	| { status: 'invalid' };

/**
 * Whether a password link works at the time: it is the latest made for its
 * user, and has not been used or expired.
 */
export async function openPasswordLink(
	db: Executor,
	token: string,
	now: Date
): Promise<PasswordLink> {
	const found = await findWorkingLink(db, 'password', token, now);
	if (!found?.userId) return { status: 'invalid' };
	const [owner] = await db
		.select({ email: user.email })
		.from(user)
		.where(eq(user.id, found.userId));
	return owner
		? { status: 'valid', email: owner.email, expiresAt: found.expiresAt }
		: { status: 'invalid' };
}

/**
 * Sets the password of the user whose password link this is, and uses the
 * link, so that it works no more. Their old password stops working, and
 * every session of theirs ends, so that whoever knew the old password is
 * signed out. Gives their email, with which the page signs them in.
 */
export async function setPassword(
	db: Database,
	now: Date,
	{ token, passwordHash }: { token: string; passwordHash: string }
): Promise<{ status: 'done'; email: string } | { status: 'invalid link' }> {
	return db.transaction(async (tx) => {
		const found = await findWorkingLink(tx, 'password', token, now);
		if (!found?.userId) return { status: 'invalid link' };
		const [owner] = await tx
			.select({ email: user.email })
			.from(user)
			.where(eq(user.id, found.userId));
		if (!owner) return { status: 'invalid link' };

		await setPasswordOf(tx, now, found.userId, passwordHash);
		await tx.delete(session).where(eq(session.userId, found.userId));
		await useLink(tx, found.id, now);
		return { status: 'done', email: owner.email };
	});
}

/** Gives the user a password, in their credential account, which it makes if they have none. */
async function setPasswordOf(
	tx: Executor,
	now: Date,
	userId: string,
	passwordHash: string
): Promise<void> {
	const updated = await tx
		.update(account)
		.set({ password: passwordHash, updatedAt: now })
		.where(credentialAccountOf(userId))
		.returning({ id: account.id });
	if (updated.length > 0) return;
	await tx.insert(account).values({
		id: randomUUID(),
		accountId: userId,
		providerId: 'credential',
		userId,
		password: passwordHash,
		createdAt: now,
		updatedAt: now
	});
}

/** The user's membership of the organisation, which gives them their role there. */
export function membershipOf(userId: typeof user.id | string, organisationId: string) {
	return and(eq(member.userId, userId), eq(member.organizationId, organisationId));
}

/** The user's credential account, with which they sign in with email and password. */
function credentialAccountOf(userId: typeof user.id | string) {
	return and(
		eq(account.userId, userId),
		eq(account.providerId, 'credential'),
		eq(account.accountId, userId)
	);
}

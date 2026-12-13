import { createHash, randomBytes } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { Database, Executor } from './db/index.ts';
import { link } from './db/schema.ts';

/** How long a set-up link works, in milliseconds. */
export const setUpLinkLifetime = 24 * 60 * 60 * 1000;

/** What a link is for. */
export type Purpose = (typeof link.purpose.enumValues)[number];

/**
 * Makes a link for the purpose, and for the user if it is a password link,
 * which works once, until the lifetime is up, and voids the earlier links for
 * the same purpose and user. Gives its token, 32 random bytes, which only the
 * link carries: the database keeps its hash alone.
 */
export async function makeLink(
	db: Database,
	{
		purpose,
		userId,
		now,
		lifetime
	}: { purpose: Purpose; userId?: string; now: Date; lifetime: number }
): Promise<string> {
	const token = randomBytes(32).toString('base64url');
	await db.transaction(async (tx) => {
		await tx
			.delete(link)
			.where(
				and(eq(link.purpose, purpose), userId ? eq(link.userId, userId) : isNull(link.userId))
			);
		await tx.insert(link).values({
			purpose,
			userId,
			tokenHash: hashOf(token),
			expiresAt: new Date(now.getTime() + lifetime)
		});
	});
	return token;
}

/**
 * The link's address: the page at the path, on the installation's public
 * address, with the token in the fragment, which a browser sends to no server
 * and puts in no referrer. The page posts it.
 */
export function linkAddress(publicAddress: string, path: string, token: string): string {
	return `${new URL(path, publicAddress).href}#${token}`;
}

/**
 * The link for the purpose with this token, if it still works at the time: it
 * exists, so no newer link has voided it, has not been used and has not
 * expired. In a transaction, the link stays locked until it ends, so that the
 * caller can use it once.
 */
export async function findWorkingLink(
	db: Executor,
	purpose: Purpose,
	token: string,
	now: Date
): Promise<typeof link.$inferSelect | undefined> {
	const [found] = await db
		.select()
		.from(link)
		.where(and(eq(link.purpose, purpose), eq(link.tokenHash, hashOf(token))))
		.for('update');
	return found && !found.usedAt && found.expiresAt > now ? found : undefined;
}

/** Marks a link used, after which it works no more. */
export async function useLink(db: Executor, id: string, now: Date): Promise<void> {
	await db.update(link).set({ usedAt: now }).where(eq(link.id, id));
}

/** The hash of a token, as the database keeps it. */
function hashOf(token: string): string {
	return createHash('sha256').update(token).digest('hex');
}

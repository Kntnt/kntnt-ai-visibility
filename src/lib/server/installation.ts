import { and, asc, eq, exists, sql } from 'drizzle-orm';
import type { Executor } from './db/index.ts';
import { member, organisation } from './db/schema.ts';

/**
 * The roles a user may have in the organisation, highest first: an
 * administrator changes everything, an integrator sees what an observer sees
 * and also connects the destinations, and an observer sees all results but
 * changes nothing.
 */
export const roles = ['administrator', 'integrator', 'observer'] as const;

/** A user's role in the organisation, which is a member's role in Better Auth's table. */
export type Role = (typeof roles)[number];

/** Whether a text, such as a form's field, names a role. */
export function isRole(text: string): text is Role {
	return (roles as readonly string[]).includes(text);
}

export interface Organisation {
	id: string;
	name: string;
	slug: string;
}

/**
 * What the installation holds, which decides what the app shows and whether
 * `link` gives a set-up link:
 *
 * - `ready`: one organisation, with an administrator, so that users sign in;
 * - `no administrator`: nobody can sign in until someone opens a set-up link,
 *   which creates the first administrator, and the organisation too where no
 *   import has created it;
 * - `several organisations`: an installation from before 0.3.0, which must be
 *   split, since an installation holds one organisation.
 */
export type Installation =
	| { state: 'ready'; organisation: Organisation }
	| { state: 'no administrator'; organisation: Organisation | undefined }
	| { state: 'several organisations'; organisations: Organisation[] };

/** Reads what the installation holds. */
export async function readInstallation(db: Executor): Promise<Installation> {
	const organisations = await db
		.select({
			id: organisation.id,
			name: organisation.name,
			slug: organisation.slug,
			administrated: sql<boolean>`${exists(
				db
					.select({ one: sql`1` })
					.from(member)
					.where(and(eq(member.organizationId, organisation.id), eq(member.role, 'administrator')))
			)}`
		})
		.from(organisation)
		.orderBy(asc(organisation.slug));
	const held = organisations.map(({ id, name, slug }) => ({ id, name, slug }));

	if (organisations.length > 1) return { state: 'several organisations', organisations: held };
	if (organisations[0]?.administrated) return { state: 'ready', organisation: held[0] };
	return { state: 'no administrator', organisation: held[0] };
}

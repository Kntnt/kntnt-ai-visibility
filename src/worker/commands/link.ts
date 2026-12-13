import { readInstallation } from '#lib/server/installation.ts';
import {
	linkAddress,
	makeLink,
	passwordLinkLifetimes,
	setUpLinkLifetime
} from '#lib/server/links.ts';
import { findUser } from '#lib/server/users.ts';
import { list } from '#lib/server/words.ts';
import { CommandError, type Command, type Context } from '../command.ts';

/**
 * `link [<email>]`. Without an email, it prints the set-up link of an
 * installation with no administrator, with which a person becomes its first
 * administrator, and sets up its organisation where no import has. Once the
 * installation has an administrator, it gives no set-up link.
 *
 * With an email, it prints a set-password link for that user, with which they
 * choose a new password, to rescue an installation whose only administrator
 * has lost theirs. It voids the user's earlier links.
 *
 * Either link works once, for 24 hours, and voids the one before. It is made
 * from the installation's public address, with its token in the fragment, so
 * that it never reaches a server's log.
 */
export const link: Command = async (context, args) => {
	if (args.length > 1) throw new CommandError('Write the command as link [<email>]');
	const [email] = args;

	const installation = await readInstallation(context.db);
	if (installation.state === 'several organisations') {
		const held = list(installation.organisations.map((o) => `${o.name} (${o.slug})`));
		throw new CommandError(
			`This installation holds several organisations, ${held}, ` +
				'and must be split, since an installation holds one. ' +
				`It gives no ${email === undefined ? 'set-up' : 'password'} link until then.`
		);
	}

	if (email === undefined) {
		if (installation.state === 'ready') {
			throw new CommandError(
				'This installation has an administrator, so it is set up. ' +
					'For a link with which a user chooses a new password, name their email, as link <email>.'
			);
		}
		await printSetUpLink(context);
	} else {
		await printPasswordLink(context, email);
	}
};

/** Prints a set-up link. */
async function printSetUpLink({ db, clock, print, publicAddress }: Context): Promise<void> {
	const address = requirePublicAddress(publicAddress);
	const token = await makeLink(db, {
		purpose: 'set-up',
		now: new Date(clock.now()),
		lifetime: setUpLinkLifetime
	});
	print(
		'Open this link to set up the tool. It works once, for 24 hours, and a new link replaces it:'
	);
	print(linkAddress(address, '/set-up', token));
}

/** Prints a set-password link for the user with the email. */
async function printPasswordLink(
	{ db, clock, print, publicAddress }: Context,
	email: string
): Promise<void> {
	const user = await findUser(db, email);
	if (!user) throw new CommandError(`There is no user with the email "${email}".`);
	const address = requirePublicAddress(publicAddress);
	const token = await makeLink(db, {
		purpose: 'password',
		userId: user.id,
		now: new Date(clock.now()),
		lifetime: passwordLinkLifetimes.command
	});
	print(
		`Open this link to choose a new password for ${user.name} (${user.email}). ` +
			'It works once, for 24 hours, and replaces any link made for them before:'
	);
	print(linkAddress(address, '/set-password', token));
}

/** The installation's public address, which every link is made from. */
function requirePublicAddress(publicAddress: string | undefined): string {
	if (!publicAddress) {
		throw new CommandError(
			'The installation’s public address is not set: AI_VISIBILITY_ADDRESS, or ORIGIN in development.'
		);
	}
	return publicAddress;
}

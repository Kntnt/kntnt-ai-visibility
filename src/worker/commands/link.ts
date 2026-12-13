import { readInstallation } from '#lib/server/installation.ts';
import { linkAddress, makeLink, setUpLinkLifetime } from '#lib/server/links.ts';
import { list } from '#lib/server/words.ts';
import { CommandError, type Command } from '../command.ts';

/**
 * `link`: prints the set-up link of an installation with no administrator,
 * with which a person becomes its first administrator, and sets up its
 * organisation where no import has. The link works once, for 24 hours, and
 * voids the one before. It is made from the installation's public address,
 * with its token in the fragment, so that it never reaches a server's log.
 * Once the installation has an administrator, it gives no set-up link.
 */
export const link: Command = async ({ db, clock, print, publicAddress }, args) => {
	if (args.length > 0) throw new CommandError('Write the command as link');

	const installation = await readInstallation(db);
	if (installation.state === 'several organisations') {
		const held = list(installation.organisations.map((o) => `${o.name} (${o.slug})`));
		throw new CommandError(
			`This installation holds several organisations, ${held}, ` +
				'and must be split, since an installation holds one. It gives no set-up link until then.'
		);
	}
	if (installation.state === 'ready') {
		throw new CommandError(
			'This installation has an administrator, so it is set up. ' +
				'For a link with which a user chooses a new password, name their email, as link <email>.'
		);
	}
	if (!publicAddress) {
		throw new CommandError(
			'The installation’s public address is not set: AI_VISIBILITY_ADDRESS, or ORIGIN in development.'
		);
	}

	const token = await makeLink(db, {
		purpose: 'set-up',
		now: new Date(clock.now()),
		lifetime: setUpLinkLifetime
	});
	print(
		'Open this link to set up the tool. It works once, for 24 hours, and a new link replaces it:'
	);
	print(linkAddress(publicAddress, '/set-up', token));
};

// The links from the interface to the guides in the repository, at the tag of
// the release that runs, so that nobody reads about another release.

/** The repository's address on GitHub, which every link to a guide leads into. */
export const repository = 'https://github.com/konzilo/konzilo-ai-visibility';

/**
 * A place in a guide: the guide, by its name in `docs/`, and a heading of
 * it, by its anchor, where the link leads to one.
 */
export interface Place {
	guide: 'running' | 'using' | 'receivers';
	heading?: string;
}

/**
 * The places in the guides that the interface links to. A test checks that
 * each guide and heading is in `docs/`, so a guide or a heading that one of
 * them names keeps its name, since released interfaces link to it.
 */
export const guides = {
	/** Help, in the user menu: the guide to using the tool. */
	using: { guide: 'using' },
	/** Destinations' link: the guide to writing a receiver. */
	receivers: { guide: 'receivers' },
	/** The page of an installation with no administrator. */
	firstAdministrator: { guide: 'running', heading: 'the-first-administrator' },
	/** The page of an installation that holds several organisations. */
	splitting: { guide: 'running', heading: 'splitting-an-installation' }
} as const satisfies Record<string, Place>;

/**
 * The address of a place in a guide at the tag of the release whose version
 * is given, such as
 * `https://github.com/konzilo/konzilo-ai-visibility/blob/v0.7.0/docs/using.md`.
 * The server gives the version to the pages that link to a guide.
 */
export function guideAddress({ guide, heading }: Place, version: string): string {
	return `${repository}/blob/v${version}/docs/${guide}.md${heading ? `#${heading}` : ''}`;
}

/**
 * The address of the changelog at the tag of the release whose version is
 * given, such as
 * `https://github.com/konzilo/konzilo-ai-visibility/blob/v0.9.0/CHANGELOG.md`,
 * which holds the notes of that release and of every one before it.
 */
export function changelogAddress(version: string): string {
	return `${repository}/blob/v${version}/CHANGELOG.md`;
}

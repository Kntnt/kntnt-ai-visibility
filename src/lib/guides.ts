// The links from the interface to the guides in the repository, at the tag of
// the release that runs, so that nobody reads about another release.

/** The repository's address on GitHub, which every link to a guide leads into. */
export const repository = 'https://github.com/Kntnt/kntnt-ai-visibility';

/**
 * A guide in `docs/` that the interface links to: running the tool, using it
 * and writing a receiver. Their names are fixed, since released interfaces
 * link to them.
 */
export type Guide = 'running' | 'using' | 'receivers';

/**
 * The address of a guide, at a heading of it if given one, at the tag of the
 * release whose version is given, such as
 * `https://github.com/Kntnt/kntnt-ai-visibility/blob/v0.7.0/docs/using.md`.
 * The server gives the version to the pages that link to a guide.
 */
export function guideAddress(guide: Guide, version: string, heading?: string): string {
	return `${repository}/blob/v${version}/docs/${guide}.md${heading ? `#${heading}` : ''}`;
}

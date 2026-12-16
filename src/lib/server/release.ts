// The release that runs, by the version that the release writes into
// package.json. The app takes it when it is built, since Vite puts the file
// into the build; the worker and the commands take it when they start, since
// Node reads the package.json in the image.
import packageJson from '../../../package.json' with { type: 'json' };

/**
 * The version of the release that runs, such as `0.7.0`, whose tag the links
 * to the guides lead to (see `#lib/guides.ts`). A build between releases has
 * the last release's version.
 */
export const version: string = packageJson.version;

/**
 * The release that runs, such as `Konzilo AI Visibility 0.8.0`. It shows in
 * Status for administrators, on the first line that `status` prints and on
 * the app's and the worker's start lines, and nowhere else: not in `/health`,
 * which anyone can reach, since the repository is public and the release
 * tells which known faults an installation has. Its version is in the links
 * to the guides, which only a user signed in and the pages shown in place of
 * the tool have.
 */
export function release(): string {
	return `Konzilo AI Visibility ${version}`;
}

/**
 * The user agent that the deliveries and the release check are sent with. It
 * names the tool but not the release that runs.
 */
export const userAgent = 'Konzilo-AI-Visibility';

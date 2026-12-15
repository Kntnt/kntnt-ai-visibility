// The release that runs, by the version that the release writes into
// package.json. The app takes it when it is built, since Vite puts the file
// into the build; the worker and the commands take it when they start, since
// Node reads the package.json in the image.
import packageJson from '../../../package.json' with { type: 'json' };

/**
 * The release that runs, such as `Kntnt AI Visibility 0.7.0`. It shows in
 * Status for administrators, on the first line that `status` prints and on
 * the app's and the worker's start lines, and nowhere else: not in `/health`,
 * which anyone can reach, since the repository is public and the release
 * tells which known faults an installation has.
 */
export function release(): string {
	return `Kntnt AI Visibility ${packageJson.version}`;
}

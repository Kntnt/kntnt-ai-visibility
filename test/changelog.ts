// The check of the fixed first line of each release's Upgrading section in
// CHANGELOG.md, which bin/upgrade reads to know whether a release asks for
// steps of whoever runs the server.

/** The two fixed first lines of a release's Upgrading section. */
export const upgradingLines = [
	'No step of your own is needed.',
	'This release asks for steps of your own, below.'
];

/**
 * The releases in the changelog after the version given, such as `0.7.0`,
 * whose Upgrading section is missing, or doesn't begin with one of the two
 * fixed lines, each as a line that says what is wrong.
 */
export function upgradingMistakes(changelog: string, after: string): string[] {
	const mistakes: string[] = [];
	for (const { version, upgrading } of releasesIn(changelog)) {
		if (!isLater(version, after)) continue;
		if (upgrading === undefined) {
			mistakes.push(`${version} has no Upgrading section`);
		} else if (!upgradingLines.includes(upgrading)) {
			const begins = upgrading === '' ? 'nothing' : `"${upgrading}"`;
			mistakes.push(
				`${version}’s Upgrading section begins with ${begins}, not one of the two fixed lines`
			);
		}
	}
	return mistakes;
}

/**
 * The releases in the changelog, by their headings, such as `## [0.8.0] –
 * 2027-01-01`, each with the first line of its Upgrading section, which is
 * empty where the section has none before the next heading, or nothing where
 * the release has no such section. It reads them as bin/upgrade's awk does:
 * the first line with more than spaces and tabs, word for word.
 */
function releasesIn(changelog: string): { version: string; upgrading?: string }[] {
	const releases: { version: string; upgrading?: string }[] = [];
	let inUpgrading = false;
	for (const line of changelog.split('\n')) {
		const heading = /^## \[(\d+\.\d+\.\d+)\]/.exec(line);
		if (heading) {
			releases.push({ version: heading[1] });
			inUpgrading = false;
		} else if (line.startsWith('#')) {
			inUpgrading = line === '### Upgrading' && releases.length > 0;
			if (inUpgrading) releases.at(-1)!.upgrading = '';
		} else if (inUpgrading && /[^ \t]/.test(line)) {
			releases.at(-1)!.upgrading = line;
			inUpgrading = false;
		}
	}
	return releases;
}

/** Whether a version of three numbers, such as `0.10.0`, is later than another, such as `0.9.0`. */
function isLater(version: string, than: string): boolean {
	const [a, b] = [version, than].map((v) => v.split('.').map(Number));
	for (let i = 0; i < 3; i++) {
		if (a[i] !== b[i]) return a[i] > b[i];
	}
	return false;
}

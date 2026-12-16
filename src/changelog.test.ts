import { readFile } from 'node:fs/promises';
import { describe, expect, test } from 'vitest';
import { upgradingMistakes } from '#test/changelog.ts';

describe('the check of the changelog’s Upgrading sections', () => {
	test('takes a release whose Upgrading section begins with one of the two fixed lines', () => {
		const changelog = [
			'# Changelog',
			'',
			'## [Unreleased]',
			'',
			'### Added',
			'',
			'- Something.',
			'',
			'## [0.9.0] – 2027-01-02',
			'',
			'### Upgrading',
			'',
			'This release asks for steps of your own, below.',
			'',
			'- **Set a variable.**',
			'',
			'## [0.8.0] – 2027-01-01',
			'',
			'### Upgrading',
			'',
			'No step of your own is needed.',
			'',
			'### Fixed',
			'',
			'- Something.',
			''
		].join('\n');

		expect(upgradingMistakes(changelog, '0.7.0')).toEqual([]);
	});

	test('finds a release after the given one without an Upgrading section, or whose section begins otherwise', () => {
		const changelog = [
			'# Changelog',
			'',
			'## [Unreleased]',
			'',
			'### Fixed',
			'',
			'## [0.10.0] – 2027-01-03',
			'',
			'### Added',
			'',
			'- Something.',
			'',
			'## [0.9.0] – 2027-01-02',
			'',
			'### Upgrading',
			'',
			'Back up the database first. No step of your own is needed.',
			'',
			'## [0.8.0] – 2027-01-01',
			'',
			'### Upgrading',
			'',
			'### Fixed',
			'',
			'## [0.7.0] – 2026-12-16',
			'',
			'### Added',
			''
		].join('\n');

		expect(upgradingMistakes(changelog, '0.7.0')).toEqual([
			'0.10.0 has no Upgrading section',
			'0.9.0’s Upgrading section begins with "Back up the database first. No step of your own is needed.", not one of the two fixed lines',
			'0.8.0’s Upgrading section begins with nothing, not one of the two fixed lines'
		]);
	});

	test('reads the first line as bin/upgrade does, word for word, so that a fixed line with a space before or after it is none', () => {
		const changelog = [
			'# Changelog',
			'',
			'## [0.9.0] – 2027-01-02',
			'',
			'### Upgrading',
			' \t',
			' No step of your own is needed.',
			'',
			'## [0.8.0] – 2027-01-01',
			'',
			'### Upgrading',
			'',
			'No step of your own is needed.\t',
			''
		].join('\n');

		expect(upgradingMistakes(changelog, '0.7.0')).toEqual([
			'0.9.0’s Upgrading section begins with " No step of your own is needed.", not one of the two fixed lines',
			'0.8.0’s Upgrading section begins with "No step of your own is needed.\t", not one of the two fixed lines'
		]);
	});
});

test('every release after 0.7.0 begins its Upgrading section with one of the two fixed lines, which bin/upgrade reads', async () => {
	const changelog = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8');

	expect(upgradingMistakes(changelog, '0.7.0')).toEqual([]);
});

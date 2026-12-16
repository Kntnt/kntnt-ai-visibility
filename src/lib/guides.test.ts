import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { anchorsIn } from '#test/document-links.ts';
import { guideAddress, guides } from './guides.ts';

test('a link to a guide leads to it, or to a heading of it, at the tag of the release', () => {
	expect(guideAddress(guides.using, '0.7.0')).toBe(
		'https://github.com/konzilo/konzilo-ai-visibility/blob/v0.7.0/docs/using.md'
	);
	expect(guideAddress(guides.firstAdministrator, '0.7.0')).toBe(
		'https://github.com/konzilo/konzilo-ai-visibility/blob/v0.7.0/docs/running.md#the-first-administrator'
	);
});

test('every guide that the interface links to is in docs/, with every heading it links to', async () => {
	for (const place of Object.values(guides)) {
		const path = fileURLToPath(new URL(`../../docs/${place.guide}.md`, import.meta.url));
		expect(existsSync(path), place.guide).toBe(true);
		if ('heading' in place) expect(await anchorsIn(path), place.guide).toContain(place.heading);
	}
	expect(Object.values(guides).map(({ guide }) => guide)).toEqual(
		expect.arrayContaining(['using', 'receivers', 'running'])
	);
});

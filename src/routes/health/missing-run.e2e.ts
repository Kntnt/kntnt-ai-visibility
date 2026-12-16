import { expect, test } from '#test/browser/test.ts';

// The example organisation, imported long ago, with no runs since, and no
// worker, which no browser test runs.
test.use({ template: 'example' });

test('reports the worker idle and a scheduled run missing, each on a line of its own', async ({
	page
}) => {
	const response = await page.goto('/health');
	expect(response?.status()).toBe(503);
	expect(await response?.text()).toBe(
		'The worker has done nothing for 5 minutes.\n' +
			'The day’s scheduled run is missing for 1 organisation.'
	);
});

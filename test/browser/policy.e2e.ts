import type { Page } from '@playwright/test';
import { expect, test } from './test.ts';

// The test that the policy stops a script put into a page is in
// src/routes/security.e2e.ts.

/** Puts a script into the page, which the policy refuses to run. */
async function putScriptInto(page: Page): Promise<void> {
	await page.evaluate(() => {
		const script = document.createElement('script');
		script.textContent = 'document.title = "ran"';
		document.body.append(script);
	});
}

test('the harness fails a test whose page breaks the policy', async ({
	page,
	policyViolations
}) => {
	test.fail();
	await page.goto('/sign-in');

	await putScriptInto(page);

	// Left in place, for the harness to fail the test on.
	await expect.poll(() => policyViolations).toHaveLength(1);
});

test('the harness watches the pages of a browser context that a test makes itself, as it does those of its own', async ({
	browser,
	app,
	policyViolations
}) => {
	const context = await browser.newContext({ baseURL: app.url });
	try {
		const page = await context.newPage();
		await page.goto('/sign-in');

		await putScriptInto(page);

		await expect.poll(() => policyViolations).toEqual([expect.stringMatching(/^script-src-elem /)]);
		policyViolations.length = 0;
	} finally {
		await context.close();
	}
});

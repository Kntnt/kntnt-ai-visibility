import {
	expectSecurityHeaders,
	redirectsToSignIn,
	responsesOfEachKind
} from '#test/browser/security.ts';
import { expect, test } from '#test/browser/test.ts';

// The example organisation, set up with one administrator.
test.use({ template: 'administrator' });

test('every kind of response carries the policy and the other security headers, and nothing of HTTPS over HTTP', async ({
	page,
	app
}) => {
	const responses = await responsesOfEachKind(page, app);

	expect(Object.keys(responses)).toHaveLength(10);
	for (const [kind, response] of Object.entries(responses)) {
		expectSecurityHeaders(kind, response, false);
	}
});

test('a visitor without a session is sent to sign-in as SvelteKit sends them, from a page, its data and an enhanced form', async ({
	page,
	app
}) => {
	const responses = await redirectsToSignIn(page, app);

	const toPage = responses['the redirect to sign-in'];
	expect(toPage.status()).toBe(303);
	expect(toPage.headers()['location']).toBe('/sign-in?to=%2Fsettings');
	for (const kind of [
		'the redirect of a page’s data to sign-in',
		'the redirect of an enhanced form to sign-in'
	]) {
		const response = responses[kind];
		expect(response.status(), kind).toBe(200);
		expect(await response.json(), kind).toEqual({
			type: 'redirect',
			status: 303,
			location: expect.stringMatching(/^\/sign-in\?to=%2Fsettings/)
		});
	}
});

test('a script put into a page, as one in an answer that got past the sanitiser would be, does not run, and the page reports it', async ({
	page,
	policyViolations
}) => {
	await page.goto('/sign-in');

	await page.evaluate(() => {
		const script = document.createElement('script');
		script.textContent = 'document.title = "ran"';
		document.body.append(script);
		const image = document.createElement('img');
		image.setAttribute('src', 'data:,');
		image.setAttribute('onerror', 'document.title = "ran"');
		document.body.append(image);
	});

	await expect
		.poll(() => policyViolations.map((violation) => violation.split(' ')[0]).toSorted())
		.toEqual(['script-src-attr', 'script-src-elem']);
	await expect(page).not.toHaveTitle('ran');
	// Read, so that the harness doesn't fail the test on them.
	policyViolations.length = 0;
});

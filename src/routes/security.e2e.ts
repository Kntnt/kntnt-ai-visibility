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

test('a visitor without a session is sent to sign-in from a page and its data, as SvelteKit sends them, and a page’s own script is told 401', async ({
	page,
	app
}) => {
	const responses = await redirectsToSignIn(page, app);

	const toPage = responses['the redirect to sign-in'];
	expect(toPage.status()).toBe(303);
	expect(toPage.headers()['location']).toBe('/sign-in?to=%2Fsettings');
	const ofData = responses['the redirect of a page’s data to sign-in'];
	expect(ofData.status()).toBe(200);
	expect(await ofData.json()).toEqual({
		type: 'redirect',
		status: 303,
		location: expect.stringMatching(/^\/sign-in\?to=%2Fsettings/)
	});
	const ofForm = responses['the refusal of an enhanced form without a session'];
	expect(ofForm.status()).toBe(401);
	expect(await ofForm.json()).toEqual({ type: 'error', error: { message: 'Unauthorized' } });

	// A fetch of a page's script, which asks for no page, such as of a file.
	const fetched = await page.request.get('/download?file=everything&format=xlsx', {
		headers: { accept: '*/*' },
		maxRedirects: 0
	});
	expect(fetched.status()).toBe(401);
	expect(await fetched.json()).toEqual({ message: 'Unauthorized' });
	expect(fetched.headers()['cache-control']).toBe('private, no-store');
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

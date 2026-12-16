import { describe, expect, test } from 'vitest';
import { signingInAgain } from './sign-in-again.svelte.ts';

describe('signing in again', () => {
	test('opens one dialog however many requests find the sign-in ended, and lets each go on once the user has signed in', async () => {
		const gone: string[] = [];
		const first = signingInAgain.ask().then(() => gone.push('the review'));
		const second = signingInAgain.ask().then(() => gone.push('the check'));

		expect(signingInAgain.open).toBe(true);
		await Promise.resolve();
		expect(gone).toEqual([]);

		signingInAgain.signedIn();
		await Promise.all([first, second]);

		expect(gone).toEqual(['the review', 'the check']);
		expect(signingInAgain.open).toBe(false);
	});

	test('opens the dialog again for a sign-in that ends again, which waits for the next', async () => {
		void signingInAgain.ask();
		signingInAgain.signedIn();
		let signedIn = false;

		const again = signingInAgain.ask().then(() => (signedIn = true));

		expect(signingInAgain.open).toBe(true);
		await Promise.resolve();
		expect(signedIn).toBe(false);
		signingInAgain.signedIn();
		await again;
		expect(signedIn).toBe(true);
	});
});

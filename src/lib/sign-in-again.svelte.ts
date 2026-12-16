/**
 * Signing in again where the sign-in has ended, as `#lib/outcome.ts` asks
 * for it and the sign-in dialog in the tool's frame does it: whether the
 * dialog is open, from when a request found that the sign-in had ended until
 * the user whose page it is has signed in again. However many requests find
 * it ended meanwhile, the page opens one dialog, and each waits for it, to be
 * made again once the user has signed in. Settings' background check of the
 * draft pauses while it is open, so that nothing asks the user anything
 * unasked.
 */
class SigningInAgain {
	/** Whether the dialog is open. */
	open = $state(false);

	/** Whether the page shows the dialog, as the tool's frame does for a user signed in. */
	shown = false;

	/**
	 * Whether the page is being reloaded, as the user asked once another user
	 * had signed in, so that nothing asks before the page is left, as
	 * Settings' leave guard does.
	 */
	reloading = false;

	/** What resolves once the user has signed in again, while the dialog is open. */
	#signedIn: Promise<void> | undefined;
	#resolve: (() => void) | undefined;

	/** Opens the dialog, unless it is open, and gives what resolves once the user has signed in again. */
	ask(): Promise<void> {
		if (!this.#signedIn) {
			this.#signedIn = new Promise((resolve) => (this.#resolve = resolve));
			this.open = true;
		}
		return this.#signedIn;
	}

	/** Closes the dialog, since the user whose page it is has signed in again, and lets every request that waited go on. */
	signedIn(): void {
		const resolve = this.#resolve;
		this.#signedIn = undefined;
		this.#resolve = undefined;
		this.open = false;
		resolve?.();
	}

	/** Reloads the page, as the user asked once another user had signed in, throwing away what was typed. */
	reload(): void {
		this.reloading = true;
		location.reload();
	}
}

export const signingInAgain = new SigningInAgain();

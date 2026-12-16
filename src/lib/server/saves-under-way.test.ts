import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { savesEnded, whileSaving } from './saves-under-way.ts';

// The saves of Settings under way in the app, which the page waits for
// before it finds out whether a save whose answer was lost was made.

/** A save that runs until it is ended, with what it gives or the error it fails with. */
function saveToEnd<T>() {
	let end!: (value: T) => void;
	let fail!: (error: Error) => void;
	const running = new Promise<T>((resolve, reject) => {
		end = resolve;
		fail = reject;
	});
	return { save: () => running, end, fail };
}

describe('the saves under way', () => {
	it('are none for an organisation whose settings nobody saves', async () => {
		expect(await savesEnded(randomUUID(), 1_000)).toBe(true);
	});

	it('are waited for until they end, and give what the save gives', async () => {
		const organisation = randomUUID();
		const { save, end } = saveToEnd<string>();
		const saving = whileSaving(organisation, save);

		const ended = savesEnded(organisation, 5_000);
		end('saved');

		expect(await saving).toBe('saved');
		expect(await ended).toBe(true);
		expect(await savesEnded(organisation, 0)).toBe(true);
	});

	it('end with a save that fails, which fails as it did', async () => {
		const organisation = randomUUID();
		const { save, fail } = saveToEnd<string>();
		const saving = whileSaving(organisation, save);

		const ended = savesEnded(organisation, 5_000);
		fail(new Error('the database refused it'));

		await expect(saving).rejects.toThrow('the database refused it');
		expect(await ended).toBe(true);
	});

	it('are waited for no longer than the limit', async () => {
		const organisation = randomUUID();
		const { save, end } = saveToEnd<void>();
		const saving = whileSaving(organisation, save);

		expect(await savesEnded(organisation, 50)).toBe(false);
		end();
		await saving;
	});

	it('of another organisation are not waited for', async () => {
		const { save, end } = saveToEnd<void>();
		const saving = whileSaving(randomUUID(), save);

		expect(await savesEnded(randomUUID(), 5_000)).toBe(true);
		end();
		await saving;
	});
});

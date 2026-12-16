import { setTimeout as sleep } from 'node:timers/promises';

// The saves of Settings under way in the app, by organisation. A save may
// run for minutes, with its test calls and the hits worked out again, and it
// goes on when the connection to the page that asked for it is lost. Before
// the page finds out whether such a save was made, it waits for the saves
// under way, so that it never finds the settings as they were before a save
// that is still being made. The app runs as one process, so its memory holds
// every save under way; one cut short by a restart was never made.

const underWay = new Map<string, Set<Promise<unknown>>>();

/** Makes a save of the organisation's settings, which `savesEnded` waits for while it runs, and gives what it gives. */
export async function whileSaving<T>(organisationId: string, save: () => Promise<T>): Promise<T> {
	const saving = save();
	const saves = underWay.get(organisationId) ?? new Set();
	underWay.set(organisationId, saves.add(saving));
	try {
		return await saving;
	} finally {
		saves.delete(saving);
		if (saves.size === 0 && underWay.get(organisationId) === saves) underWay.delete(organisationId);
	}
}

/**
 * Waits until no save of the organisation's settings is under way, for at
 * most the limit, in milliseconds, and gives whether none is.
 */
export async function savesEnded(organisationId: string, limit: number): Promise<boolean> {
	const saves = [...(underWay.get(organisationId) ?? [])];
	if (saves.length === 0) return true;
	const timer = new AbortController();
	const ended = Promise.allSettled(saves).then(() => true);
	const passed = sleep(limit, false, { signal: timer.signal }).catch(() => false);
	try {
		return await Promise.race([ended, passed]);
	} finally {
		timer.abort();
	}
}

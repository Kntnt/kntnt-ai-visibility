import { expect, test } from 'vitest';
import { changeRecordsPerPage, statusUpdate } from './address.ts';

test('the update of Status gives the change records chosen', () => {
	expect(statusUpdate({ kind: null, shown: changeRecordsPerPage })).toBe('/status?/update');
	expect(statusUpdate({ kind: 'question', shown: 100 })).toBe(
		'/status?kind=question&shown=100&/update'
	);
});

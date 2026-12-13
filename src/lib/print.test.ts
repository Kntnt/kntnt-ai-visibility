import { expect, test } from 'vitest';
import { printsLinesOfItsOwn } from './print.ts';

// The user agents of current browsers on the desktop and on phones. Firefox,
// and Safari on a Mac, print their headers and footers over a page without
// margins, and each has a switch for them in its print dialog. A phone's
// print dialog has none.
test.for([
	[
		'Firefox',
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 15.7; rv:146.0) Gecko/20100101 Firefox/146.0',
		true
	],
	[
		'Firefox on Windows',
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0',
		true
	],
	[
		'Safari',
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Safari/605.1.15',
		true
	],
	[
		'Safari on an iPhone',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.2 Mobile/15E148 Safari/604.1',
		false
	],
	[
		'Chrome',
		'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
		false
	],
	[
		'Edge',
		'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0',
		false
	],
	[
		'Chrome on an iPhone',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.92 Mobile/15E148 Safari/604.1',
		false
	],
	[
		'Firefox on an iPhone',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/146.0 Mobile/15E148 Safari/605.1.15',
		false
	],
	[
		'Edge on an iPhone',
		'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 EdgiOS/143.0.3650.75 Mobile/15E148 Safari/605.1.15',
		false
	]
] as const)('%s prints lines of its own on a page without margins: %s', ([, agent, prints]) => {
	expect(printsLinesOfItsOwn(agent)).toBe(prints);
});

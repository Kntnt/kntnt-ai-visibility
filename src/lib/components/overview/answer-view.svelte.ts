/** How the side sheet shows an answer's text: formatted, as the provider's app would show it, or as raw text. */
export type AnswerView = 'formatted' | 'raw';

/** Where the browser keeps the choice. */
const key = 'kav-answer-view';

/** The choice kept in the browser, or formatted, the default, as on the server. */
function kept(): AnswerView {
	// On the server, Node's own storage would only warn.
	if (typeof window === 'undefined') return 'formatted';
	try {
		return localStorage.getItem(key) === 'raw' ? 'raw' : 'formatted';
	} catch {
		// The browser allows no storage.
		return 'formatted';
	}
}

let view: AnswerView = $state(kept());

/**
 * How the side sheet shows an answer's text, one choice for every answer,
 * which the browser remembers across visits.
 */
export const answerView = {
	get current(): AnswerView {
		return view;
	},
	set current(choice: AnswerView) {
		view = choice;
		try {
			localStorage.setItem(key, choice);
		} catch {
			// Remembered until the page is left, where the browser keeps nothing.
		}
	}
};

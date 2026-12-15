import type { About, Cell, Column, Table } from '#lib/server/writers/table.ts';

// Tables for the writers' tests, which need no database: columns and pages
// of rows as a test gives them, read as from a database, with what the file
// holds.

/** What a file of Example Ltd's answers holds, with no filters, made on 15 January 2027. */
export const about: About = {
	organisation: { slug: 'example', name: 'Example Ltd', timeZone: 'Europe/London' },
	file: 'answers',
	period: { first: '2027-01-04', last: '2027-01-14' },
	comparison: null,
	filters: { providers: [], groups: [], question: null },
	madeAt: new Date('2027-01-15T09:30:00Z')
};

/** The title of a file of the answers, in each language. */
export const title = { en: 'Answers', sv: 'Svaren' };

/** A table of these columns, with these pages of rows, holding what `about` says, with its title. */
export function tableOf(columns: Column[], ...pages: (Cell[][] | Error)[]): Table {
	return { about, title, columns, pages: inPages(pages) };
}

/** The pages, each read as from a database, one at a time; an error is thrown where it stands. */
export async function* inPages(pages: (Cell[][] | Error)[]): AsyncGenerator<Cell[][]> {
	for (const page of pages) {
		await Promise.resolve();
		if (page instanceof Error) throw page;
		yield page;
	}
}

import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import { exportName, readDownload } from '#lib/exports.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { database } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { exportFile } from '#lib/server/exports.ts';
import { UnknownGroupError } from '#lib/server/metrics.ts';
import { overviewRequest } from '#lib/server/overview.ts';
import { logUnexpectedError } from '#lib/server/unexpected-errors.ts';
import { writers } from '#lib/server/writers/formats.ts';
import { RefusedTable } from '#lib/server/writers/table.ts';
import type { RequestHandler } from './$types';

/**
 * A file of the exports, in a format, as `file` and `format` in the query
 * string name them, for the period, comparison and filters that the
 * Overview's keys in it choose, falling back from a value as the Overview
 * does, in the user's language where the format has words, as Excel does.
 * Every user signed in may download one; the hook sends a visitor to
 * sign-in, and refuses a page's fetch without a session with 401. The response is an attachment, named for the organisation, the
 * file and the period, and streamed as it is written, so that a file of
 * years starts at once and never times out; a file made as a whole, as an
 * Excel file is, starts once it is made. A file that its format can't hold
 * is refused with 422 and a message that says what to choose instead. A
 * file whose rows fail once it has begun ends short, as an error, so that the
 * browser ends the download as failed, rather than saving part of it as if it
 * were whole.
 */
export const GET: RequestHandler = async (event) => {
	const { locals, url } = event;
	const asked = readDownload(url.searchParams);
	// An installation that is not ready has no Overview to download from.
	if (locals.notice || asked === undefined) error(404);
	const organisation = locals.organisation!;
	const db = database();
	const now = new Date(systemClock.now());
	const request = await overviewRequest(db, {
		organisationId: organisation.id,
		query: url.searchParams,
		now
	});
	const table = await exportFile(db, { ...request, file: asked.file, madeAt: now }).catch(
		(cause: unknown) => {
			// A group renamed or removed since the query string was read.
			if (cause instanceof UnknownGroupError) error(400);
			throw cause;
		}
	);
	const writer = writers[asked.format];
	const written = await writer.write(table, getLocale()).catch((cause: unknown) => {
		if (cause instanceof RefusedTable) error(422, cause.message);
		throw cause;
	});
	const name = exportName(organisation.slug, asked.file, request.period, asked.format);
	// The response has begun, so an error ends it short, and goes to the log
	// with a reference, as an unexpected error does, unless the browser has
	// stopped the download.
	written.on('error', (cause: Error & { code?: string }) => {
		if (cause.code !== 'ABORT_ERR') logUnexpectedError(event, cause);
	});
	return new Response(Readable.toWeb(written) as ReadableStream<Uint8Array>, {
		headers: {
			'content-type': writer.contentType,
			'content-disposition': `attachment; filename="${name}"`
		}
	});
};

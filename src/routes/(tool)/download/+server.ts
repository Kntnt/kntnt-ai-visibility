import { Readable } from 'node:stream';
import { error } from '@sveltejs/kit';
import { exportName, readDownload } from '#lib/exports.ts';
import { database } from '#lib/server/app.ts';
import { systemClock } from '#lib/server/clock.ts';
import { exportFile } from '#lib/server/exports.ts';
import { UnknownGroupError } from '#lib/server/metrics.ts';
import { overviewRequest } from '#lib/server/overview.ts';
import { writers } from '#lib/server/writers/formats.ts';
import type { RequestHandler } from './$types';

/**
 * A file of the exports, in a format, as `file` and `format` in the query
 * string name them, for the period, comparison and filters that the
 * Overview's keys in it choose, falling back from a value as the Overview
 * does. Every user signed in may download one, and the hook sends a visitor
 * to sign-in. The response is an attachment, named for the organisation,
 * the file and the period, and streamed as it is written, so that a file of
 * years starts at once and never times out.
 */
export const GET: RequestHandler = async ({ locals, url }) => {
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
	const written = writer.write(table);
	// The response has begun, so an error ends it short, and goes to the log,
	// unless the browser has stopped the download.
	written.on('error', (cause: Error & { code?: string }) => {
		if (cause.code !== 'ABORT_ERR') console.error(cause);
	});
	const name = exportName(organisation.slug, asked.file, request.period, asked.format);
	return new Response(Readable.toWeb(written) as ReadableStream<Uint8Array>, {
		headers: {
			'content-type': writer.contentType,
			'content-disposition': `attachment; filename="${name}"`
		}
	});
};

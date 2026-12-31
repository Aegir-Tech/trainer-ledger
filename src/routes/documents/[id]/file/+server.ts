import { error } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { contentDisposition } from '#lib/server/documents/filetype.ts';
import { downloadName } from '#lib/server/documents/names.ts';
import { getDocument, openDocumentFile } from '#lib/server/documents/store.ts';
import type { RequestHandler } from './$types';

const INLINE = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export const GET: RequestHandler = async ({ params, url, request }) => {
	const { db, docsDir } = app();
	const doc = getDocument(db, params.id);
	if (!doc) error(404, 'Document not found');
	const kind = url.searchParams.has('download') || !INLINE.has(doc.mediaType) ? 'attachment' : 'inline';
	const disposition = contentDisposition(kind, downloadName(doc.name, doc.mediaType));
	const opened = await openDocumentFile(docsDir, doc, request.signal).catch((err) => {
		if (request.signal.aborted) return null;
		throw err;
	});
	// Whoever asked has gone, so nobody sees this.
	if (!opened) return new Response(null, { status: 499 });
	const { size, body } = opened;
	return new Response(body, {
		headers: {
			'Content-Type': doc.mediaType,
			'Content-Length': String(size),
			'Content-Disposition': disposition,
			'Cache-Control': 'private, no-store',
			// Lets the document page embed a PDF preview; no other site may frame it.
			'X-Frame-Options': 'SAMEORIGIN',
			'Content-Security-Policy': "frame-ancestors 'self'"
		}
	});
};

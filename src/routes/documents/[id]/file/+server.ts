import { error } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { contentDisposition } from '#lib/server/documents/filetype.ts';
import { downloadName } from '#lib/server/documents/names.ts';
import { getDocument, readDocumentFile } from '#lib/server/documents/store.ts';
import type { RequestHandler } from './$types';

const INLINE = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export const GET: RequestHandler = ({ params, url }) => {
	const { db, docsDir } = app();
	const doc = getDocument(db, params.id);
	if (!doc) error(404, 'Document not found');
	const bytes = readDocumentFile(docsDir, doc);
	const kind = url.searchParams.has('download') || !INLINE.has(doc.mediaType) ? 'attachment' : 'inline';
	return new Response(new Uint8Array(bytes), {
		headers: {
			'Content-Type': doc.mediaType,
			'Content-Length': String(bytes.length),
			'Content-Disposition': contentDisposition(kind, downloadName(doc.name, doc.mediaType)),
			'Cache-Control': 'private, no-store',
			// Lets the document page embed a PDF preview; no other site may frame it.
			'X-Frame-Options': 'SAMEORIGIN',
			'Content-Security-Policy': "frame-ancestors 'self'"
		}
	});
};

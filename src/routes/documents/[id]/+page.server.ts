import { error, fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { getCandidate } from '#lib/server/candidates/candidates.ts';
import { DocumentError, MAX_DOCUMENT_BYTES, getDocument, replacementOf, saveDocument } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES, STATUS_LABELS } from '#lib/server/documents/types.ts';
import type { Actions, PageServerLoad } from './$types';

const link = (d: { id: string; originalName: string } | undefined) => (d ? { id: d.id, name: d.originalName } : null);

export const load: PageServerLoad = ({ params }) => {
	const { db } = app();
	const doc = getDocument(db, params.id);
	if (!doc) error(404, 'Document not found');
	return {
		doc: {
			id: doc.id,
			name: doc.originalName,
			type: DOCUMENT_TYPES[doc.docType],
			status: STATUS_LABELS[doc.status],
			superseded: doc.status === 'superseded',
			mediaType: doc.mediaType,
			sizeBytes: doc.sizeBytes,
			sha256: doc.sha256,
			note: doc.note,
			uploadedAt: doc.uploadedAt,
			uploadedBy: doc.uploadedBy
		},
		candidate: doc.candidateId ? { id: doc.candidateId, name: getCandidate(db, doc.candidateId)?.fullName ?? '' } : null,
		replaces: link(doc.replacesId ? getDocument(db, doc.replacesId) : undefined),
		replacedBy: link(replacementOf(db, doc.id))
	};
};

export const actions: Actions = {
	replace: async ({ params, request, locals }) => {
		const { db, docsDir } = app();
		const old = getDocument(db, params.id);
		if (!old) error(404, 'Document not found');
		const data = await request.formData();
		const file = data.get('file');
		if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Choose a replacement file.' });
		if (file.size > MAX_DOCUMENT_BYTES) return fail(400, { error: 'Files can be at most 25 MB.' });

		let id: string;
		try {
			id = saveDocument(
				db,
				docsDir,
				{
					bytes: new Uint8Array(await file.arrayBuffer()),
					originalName: file.name,
					docType: old.docType,
					note: String(data.get('note') ?? old.note),
					uploader: locals.owner!,
					replacesId: old.id,
					candidateId: old.candidateId ?? undefined
				},
				new Date()
			).id;
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { error: err.message });
			throw err;
		}
		redirect(303, `/documents/${id}`);
	}
};

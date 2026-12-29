import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { listCandidates } from '#lib/server/candidates/candidates.ts';
import { DocumentError, MAX_DOCUMENT_BYTES, listDocuments, saveDocument } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES, STATUS_LABELS } from '#lib/server/documents/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const candidates = listCandidates(app().db);
	const names = new Map(candidates.map((c) => [c.id, c.fullName]));
	return {
	documents: listDocuments(app().db).map((d) => ({
		id: d.id,
		name: d.originalName,
		type: DOCUMENT_TYPES[d.docType],
		status: STATUS_LABELS[d.status],
		mediaType: d.mediaType,
		sizeBytes: d.sizeBytes,
		uploadedAt: d.uploadedAt,
		candidateId: d.candidateId,
		candidate: d.candidateId ? (names.get(d.candidateId) ?? '') : ''
	})),
	types: Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label })),
	candidates: candidates.map((c) => ({ id: c.id, name: c.fullName }))
	};
};

export const actions: Actions = {
	upload: async ({ request, locals }) => {
		const data = await request.formData();
		const file = data.get('file');
		const docType = String(data.get('docType') ?? '');
		const note = String(data.get('note') ?? '');
		const candidateId = String(data.get('candidateId') ?? '') || undefined;
		if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Choose a file to upload.', docType, note });
		if (file.size > MAX_DOCUMENT_BYTES) return fail(400, { error: 'Files can be at most 25 MB.', docType, note });

		try {
			const doc = saveDocument(
				app().db,
				app().docsDir,
				{ bytes: new Uint8Array(await file.arrayBuffer()), originalName: file.name, docType, note, uploader: locals.owner!, candidateId },
				new Date()
			);
			return { uploaded: doc.originalName };
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { error: err.message, docType, note });
			throw err;
		}
	}
};

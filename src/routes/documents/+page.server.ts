import { fail } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { listPeople } from '#lib/server/people/people.ts';
import { DocumentError, MAX_DOCUMENT_BYTES, listDocuments, saveDocument } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES, STATUS_LABELS } from '#lib/server/documents/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const people = listPeople(app().db);
	const names = new Map(people.map((p) => [p.id, p.fullName]));
	return {
	documents: listDocuments(app().db).map((d) => ({
		id: d.id,
		name: d.name,
		type: DOCUMENT_TYPES[d.docType],
		status: STATUS_LABELS[d.status],
		mediaType: d.mediaType,
		sizeBytes: d.sizeBytes,
		uploadedAt: d.uploadedAt,
		personId: d.personId,
		person: d.personId ? (names.get(d.personId) ?? '') : ''
	})),
	types: Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label })),
	people: people.map((p) => ({ id: p.id, name: p.fullName }))
	};
};

export const actions: Actions = {
	upload: async ({ request, locals }) => {
		const data = await request.formData();
		const file = data.get('file');
		const docType = String(data.get('docType') ?? '');
		const note = String(data.get('note') ?? '');
		const name = String(data.get('name') ?? '');
		const personId = String(data.get('personId') ?? '') || undefined;
		if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Choose a file to upload.', docType, note, name });
		if (file.size > MAX_DOCUMENT_BYTES) return fail(400, { error: 'Files can be at most 25 MB.', docType, note, name });

		try {
			const doc = saveDocument(
				app().db,
				app().docsDir,
				{ bytes: new Uint8Array(await file.arrayBuffer()), originalName: file.name, name, docType, note, uploader: locals.owner!, personId },
				new Date()
			);
			return { uploaded: doc.name };
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { error: err.message, docType, note, name });
			throw err;
		}
	}
};

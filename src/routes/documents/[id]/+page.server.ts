import { error, fail, redirect } from '@sveltejs/kit';
import { app, findPack } from '#lib/server/context.ts';
import { proofFor } from '#lib/server/courses/proof.ts';
import { getPerson } from '#lib/server/people/people.ts';
import { DocumentError, MAX_DOCUMENT_BYTES, getDocument, renameDocument, renamesOf, replacementOf, saveDocument } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES } from '#lib/server/documents/types.ts';
import type { Actions, PageServerLoad } from './$types';

const link = (d: { id: string; name: string } | undefined) => (d ? { id: d.id, name: d.name } : null);

export const load: PageServerLoad = ({ params }) => {
	const { db } = app();
	const doc = getDocument(db, params.id);
	if (!doc) error(404, 'Document not found');
	return {
		doc: {
			id: doc.id,
			name: doc.name,
			givenName: doc.givenName,
			defaultName: doc.defaultName,
			originalName: doc.originalName,
			type: DOCUMENT_TYPES[doc.docType],
			proof: proofFor(db, [doc], findPack).get(doc.id)!,
			superseded: doc.status === 'superseded',
			mediaType: doc.mediaType,
			sizeBytes: doc.sizeBytes,
			sha256: doc.sha256,
			note: doc.note,
			uploadedAt: doc.uploadedAt,
			uploadedBy: doc.uploadedBy
		},
		person: doc.personId ? { id: doc.personId, name: getPerson(db, doc.personId)?.fullName ?? '' } : null,
		replaces: link(doc.replacesId ? getDocument(db, doc.replacesId) : undefined),
		replacedBy: link(replacementOf(db, doc.id)),
		renames: renamesOf(db, doc.id)
	};
};

export const actions: Actions = {
	rename: async ({ params, request, locals }) => {
		const { db } = app();
		if (!getDocument(db, params.id)) error(404, 'Document not found');
		const renameTo = String((await request.formData()).get('name') ?? '');
		try {
			renameDocument(db, params.id, renameTo, locals.owner!, new Date());
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { renameError: err.message, renameTo });
			throw err;
		}
		return { renamed: true };
	},

	replace: async ({ params, request, locals }) => {
		const { db, docsDir } = app();
		const old = getDocument(db, params.id);
		if (!old) error(404, 'Document not found');
		const data = await request.formData();
		const file = data.get('file');
		// Without the field, the new version keeps the name of the one it replaces.
		const replaceName = data.has('name') ? String(data.get('name')) : undefined;
		if (!(file instanceof File) || file.size === 0) return fail(400, { error: 'Choose a replacement file.', replaceName });
		if (file.size > MAX_DOCUMENT_BYTES) return fail(400, { error: 'Files can be at most 25 MB.', replaceName });

		let id: string;
		try {
			id = saveDocument(
				db,
				docsDir,
				{
					bytes: new Uint8Array(await file.arrayBuffer()),
					originalName: file.name,
					name: replaceName,
					docType: old.docType,
					note: String(data.get('note') ?? old.note),
					uploader: locals.owner!,
					replacesId: old.id,
					personId: old.personId ?? undefined
				},
				new Date()
			).id;
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { error: err.message, replaceName });
			throw err;
		}
		redirect(303, `/documents/${id}`);
	}
};

import { error, fail } from '@sveltejs/kit';
import { app, findPack } from '#lib/server/context.ts';
import { bringListMessage, communications, itemsFor, markCommunicated } from '#lib/server/candidates/bringlist.ts';
import { CANDIDATE_STATUSES, CandidateError, currentStandards, getCandidate, updateCandidate } from '#lib/server/candidates/candidates.ts';
import { candidateView } from '#lib/server/candidates/view.ts';
import { DocumentError, MAX_DOCUMENT_BYTES, listDocuments, saveDocument } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES, STATUS_LABELS as DOC_STATUS } from '#lib/server/documents/types.ts';
import { getSettings } from '#lib/server/settings.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

const load404 = (id: string) => getCandidate(app().db, id) ?? error(404, 'Candidate not found');

export const load: PageServerLoad = ({ params }) => {
	const { db, bringList } = app();
	const candidate = load404(params.id);
	const view = candidateView(db, candidate, findPack);
	const items = itemsFor(bringList, candidate.track);
	const decision = currentStandards(db, candidate.id);
	return {
		candidate: { ...candidate, trackLabel: TRACK_LABELS[candidate.track], statusLabel: CANDIDATE_STATUSES[candidate.status] },
		missingPack: 'missing' in view ? view.missing : null,
		summary: 'summary' in view ? view.summary : null,
		standards: decision && {
			...decision,
			title: 'pack' in view ? view.pack.title : decision.packId,
			draft: 'pack' in view && view.pack.review.status === 'draft',
			effectiveDate: 'pack' in view ? view.pack.effectiveDate : null
		},
		bring: {
			items: items.map((i) => i.label),
			message: bringListMessage(candidate, items, getSettings(db).trainerName),
			sent: communications(db, candidate.id)
		},
		documents: listDocuments(db, { candidateId: candidate.id }).map((d) => ({
			id: d.id,
			name: d.originalName,
			type: DOCUMENT_TYPES[d.docType],
			status: DOC_STATUS[d.status],
			uploadedAt: d.uploadedAt
		})),
		documentTypes: Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label })),
		statuses: Object.entries(CANDIDATE_STATUSES).map(([value, label]) => ({ value, label }))
	};
};

export const actions: Actions = {
	update: async ({ params, request }) => {
		load404(params.id);
		const data = Object.fromEntries(await request.formData()) as Record<string, string>;
		try {
			updateCandidate(
				app().db,
				params.id,
				{
					fullName: data.fullName ?? '',
					email: data.email ?? '',
					phone: data.phone ?? '',
					memberNumber: data.memberNumber ?? '',
					track: '',
					notes: data.notes ?? '',
					status: data.status ?? ''
				},
				new Date()
			);
		} catch (err) {
			if (err instanceof CandidateError) return fail(400, { detailsError: err.message });
			throw err;
		}
		return { detailsSaved: true };
	},

	upload: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		const file = data.get('file');
		const docType = String(data.get('docType') ?? '');
		if (!(file instanceof File) || file.size === 0) return fail(400, { uploadError: 'Choose a file to upload.' });
		if (file.size > MAX_DOCUMENT_BYTES) return fail(400, { uploadError: 'Files can be at most 25 MB.' });
		try {
			const doc = saveDocument(
				app().db,
				app().docsDir,
				{
					bytes: new Uint8Array(await file.arrayBuffer()),
					originalName: file.name,
					docType,
					note: String(data.get('note') ?? ''),
					uploader: locals.owner!,
					candidateId: params.id
				},
				new Date()
			);
			return { uploaded: doc.originalName };
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { uploadError: err.message });
			throw err;
		}
	},

	communicated: ({ params, locals }) => {
		const candidate = load404(params.id);
		markCommunicated(app().db, candidate.id, itemsFor(app().bringList, candidate.track), locals.owner!, new Date());
		return { communicated: true };
	}
};

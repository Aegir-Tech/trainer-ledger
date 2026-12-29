import { error, fail } from '@sveltejs/kit';
import { app, findPack } from '#lib/server/context.ts';
import { bringListMessage, communications, itemsFor, markCommunicated } from '#lib/server/candidates/bringlist.ts';
import { CANDIDATE_STATUSES, CandidateError, currentStandards, getCandidate, updateCandidate } from '#lib/server/candidates/candidates.ts';
import {
	IEC_STATES,
	IecError,
	addSubmission,
	closure,
	iecStatus,
	listSubmissions,
	markProcessed,
	recordIecState,
	type IecState
} from '#lib/server/candidates/iec.ts';
import { candidateView } from '#lib/server/candidates/view.ts';
import { DocumentError, listDocuments } from '#lib/server/documents/store.ts';
import { saveUploads } from '#lib/server/documents/upload.ts';
import { localDate } from '#lib/server/standards/dates.ts';
import { DOCUMENT_TYPES, STATUS_LABELS as DOC_STATUS } from '#lib/server/documents/types.ts';
import { getSettings } from '#lib/server/settings.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

const load404 = (id: string) => getCandidate(app().db, id) ?? error(404, 'Candidate not found');

function actorFor(owner: string) {
	const { trainerName, trainerMember } = getSettings(app().db);
	return { user: owner, trainerName, trainerMember };
}

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

function iecPanel(candidateId: string, summary: Parameters<typeof closure>[2] | null) {
	const { db, submissionForms } = app();
	const status = iecStatus(db, candidateId);
	return {
		current: status.current && { ...status.current, label: IEC_STATES[status.current.state] },
		history: status.history.map((h) => ({ ...h, label: IEC_STATES[h.state] })),
		closure: summary ? closure(db, candidateId, summary, status) : null,
		submissions: listSubmissions(db, candidateId),
		forms: submissionForms,
		states: Object.entries(IEC_STATES).map(([value, label]) => ({ value, label })),
		folderOpen: status.current?.state === 'completed'
	};
}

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
		iec: candidate.track === 'iec' ? iecPanel(candidate.id, 'summary' in view ? view.summary : null) : null,
		today: localDate(new Date()),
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
		try {
			const ids = await saveUploads(
				app().db,
				app().docsDir,
				data,
				'files',
				{ docType: text(data, 'docType'), note: text(data, 'note'), uploader: locals.owner!, candidateId: params.id },
				new Date()
			);
			if (ids.length === 0) return fail(400, { uploadError: 'Choose a file or take a photo.' });
			const names = data.getAll('files').flatMap((f) => (f instanceof File && f.size > 0 ? [f.name] : []));
			return { uploaded: names.join(', ') };
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { uploadError: err.message });
			throw err;
		}
	},

	iecState: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		try {
			recordIecState(
				app().db,
				params.id,
				{ state: text(data, 'state') as IecState, onDate: text(data, 'onDate'), notes: text(data, 'notes') },
				actorFor(locals.owner!),
				new Date(),
				localDate(new Date())
			);
		} catch (err) {
			if (err instanceof IecError) return fail(400, { iecError: err.message });
			throw err;
		}
		return { iecSaved: true };
	},

	folder: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		if (iecStatus(app().db, params.id).current?.state !== 'completed') return fail(400, { folderError: 'Capture the folder after the IEC is completed.' });
		try {
			const ids = await saveUploads(
				app().db,
				app().docsDir,
				data,
				'files',
				{ docType: 'record_folder', note: 'Completed record folder', uploader: locals.owner!, candidateId: params.id },
				new Date()
			);
			if (ids.length === 0) return fail(400, { folderError: 'Take or choose at least one photo of the folder.' });
			return { folderSaved: ids.length };
		} catch (err) {
			if (err instanceof DocumentError) return fail(400, { folderError: err.message });
			throw err;
		}
	},

	submit: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		const chosen = text(data, 'formName');
		const formName = chosen === '__other' ? text(data, 'otherName') : chosen;
		// Check the cheap fields first so a rejected submission does not leave its photos behind.
		if (!formName) return fail(400, { submitError: 'Enter the form name.' });
		if (!text(data, 'submittedOn')) return fail(400, { submitError: 'Enter the submission date.' });
		try {
			const ids = await saveUploads(
				app().db,
				app().docsDir,
				data,
				'files',
				{ docType: 'submitted_form', note: `Submitted: ${formName}`, uploader: locals.owner!, candidateId: params.id },
				new Date()
			);
			addSubmission(
				app().db,
				params.id,
				{ formName, submittedOn: text(data, 'submittedOn'), notes: text(data, 'notes'), documentIds: ids },
				actorFor(locals.owner!),
				new Date(),
				localDate(new Date())
			);
		} catch (err) {
			if (err instanceof IecError || err instanceof DocumentError) return fail(400, { submitError: err.message });
			throw err;
		}
		return { submitted: formName };
	},

	processed: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		try {
			markProcessed(
				app().db,
				params.id,
				text(data, 'submissionId'),
				{ processedOn: text(data, 'processedOn'), reference: text(data, 'reference') },
				actorFor(locals.owner!),
				new Date(),
				localDate(new Date())
			);
		} catch (err) {
			if (err instanceof IecError) return fail(400, { processedError: err.message });
			throw err;
		}
		return { processedSaved: true };
	},

	communicated: ({ params, locals }) => {
		const candidate = load404(params.id);
		markCommunicated(app().db, candidate.id, itemsFor(app().bringList, candidate.track), locals.owner!, new Date());
		return { communicated: true };
	}
};

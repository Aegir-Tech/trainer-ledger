import { error, fail, redirect } from '@sveltejs/kit';
import { app, findPack } from '#lib/server/context.ts';
import { getCandidate } from '#lib/server/candidates/candidates.ts';
import { candidateView } from '#lib/server/candidates/view.ts';
import {
	METHODS,
	VERIFICATION_STATES,
	VerificationError,
	evidenceFor,
	history,
	latestVerifications,
	recordVerification,
	type Method
} from '#lib/server/candidates/verifications.ts';
import { iecStatus } from '#lib/server/candidates/iec.ts';
import { DocumentError, listDocuments } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES, suggestDocumentType } from '#lib/server/documents/types.ts';
import { saveUploads } from '#lib/server/documents/upload.ts';
import { getSettings } from '#lib/server/settings.ts';
import { localDate } from '#lib/server/standards/dates.ts';
import { evaluate, type VerificationState } from '#lib/server/standards/evaluate.ts';
import { findRequirement } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

function resolve(candidateId: string, requirementId: string) {
	const { db } = app();
	const candidate = getCandidate(db, candidateId) ?? error(404, 'Candidate not found');
	const view = candidateView(db, candidate, findPack);
	if (!('pack' in view)) error(409, 'The standards pack for this candidate is not installed');
	const found = findRequirement(view.pack, requirementId);
	if (!found || !found.requirement.tracks.includes(candidate.track)) error(404, 'Requirement not found for this candidate');
	return { db, candidate, pack: view.pack, ...found };
}

export const load: PageServerLoad = ({ params }) => {
	const { db, candidate, pack, requirement, item } = resolve(params.id, params.requirementId);
	const settings = getSettings(db);
	const latest = latestVerifications(db, candidate.id);
	const context = candidate.track === 'iec' ? { iecStartedOn: iecStatus(db, candidate.id).startedOn ?? undefined } : {};
	const status = evaluate(requirement, latest, localDate(new Date()), settings.warnDays, context);
	const current = item ? status.items!.find((i) => i.id === item.id)! : status;
	const rule = item ? ({ kind: 'confirm' } as const) : requirement.rule;
	const previous = latest.get(params.requirementId);
	return {
		candidate: { id: candidate.id, fullName: candidate.fullName },
		requirement: {
			id: params.requirementId,
			anchor: requirement.id,
			label: item ? `${requirement.label}: ${item.label}` : requirement.label,
			evidence: requirement.evidence,
			source: requirement.source,
			packVersion: pack.version,
			rule,
			allowNotApplicable: !item && requirement.allowNotApplicable === true,
			requireConductedBy: !item && requirement.requireConductedBy === true,
			requireEvidence: !item && requirement.requireEvidence === true
		},
		verifier: { name: settings.trainerName, member: settings.trainerMember },
		status: { state: current.state, detail: current.detail },
		needsReason: previous?.state === 'verified',
		defaults: {
			state: previous?.state ?? 'verified',
			method: requirement.requireConductedBy && !item ? 'external_record' : '',
			conductedBy: previous?.conductedBy ?? '',
			conductedByMember: previous?.conductedByMember ?? '',
			docType: suggestDocumentType(params.requirementId),
			today: localDate(new Date())
		},
		states: Object.entries(VERIFICATION_STATES).map(([value, label]) => ({ value, label })),
		documentTypes: Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label })),
		methods: Object.entries(METHODS).map(([value, label]) => ({ value, label })),
		documents: listDocuments(db, { candidateId: candidate.id }).map((d) => ({ id: d.id, name: d.originalName, type: DOCUMENT_TYPES[d.docType] })),
		history: history(db, candidate.id, [params.requirementId]).map((h) => ({
			...h,
			stateLabel: VERIFICATION_STATES[h.state],
			methodLabel: h.method ? METHODS[h.method] : '',
			evidence: evidenceFor(db, h.id)
		}))
	};
};

const str = (data: FormData, key: string) => String(data.get(key) ?? '').trim();
const optional = (value: string) => (value === '' ? null : value);

export const actions: Actions = {
	default: async ({ params, request, locals }) => {
		const { db, candidate, pack, requirement } = resolve(params.id, params.requirementId);
		const data = await request.formData();
		const number = str(data, 'valueNumber');
		const input = {
			requirementId: params.requirementId,
			state: str(data, 'state') as VerificationState,
			method: str(data, 'method') as Method | '',
			conductedBy: str(data, 'conductedBy'),
			conductedByMember: str(data, 'conductedByMember'),
			verifiedOn: optional(str(data, 'verifiedOn')),
			valueNumber: number === '' ? null : Number(number),
			valueDate: optional(str(data, 'valueDate')),
			expiresOn: optional(str(data, 'expiresOn')),
			notes: str(data, 'notes'),
			reason: str(data, 'reason'),
			documentIds: data.getAll('documentIds').map(String)
		};
		const settings = getSettings(db);
		const actor = { user: locals.owner!, trainerName: settings.trainerName, trainerMember: settings.trainerMember };
		try {
			// New photos or scans are stored first, then cited as evidence with any chosen existing documents.
			const uploaded = await saveUploads(
				db,
				app().docsDir,
				data,
				'files',
				{ docType: str(data, 'docType'), note: `Evidence for ${requirement.label}`, uploader: locals.owner!, candidateId: candidate.id },
				new Date()
			);
			input.documentIds.push(...uploaded);
			recordVerification(db, pack, candidate.id, input, actor, new Date(), localDate(new Date()));
		} catch (err) {
			if (err instanceof VerificationError || err instanceof DocumentError) return fail(400, { error: err.message, values: input });
			throw err;
		}
		redirect(303, `/candidates/${candidate.id}#${requirement.id}`);
	}
};

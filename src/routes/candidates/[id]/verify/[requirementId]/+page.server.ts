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
import { listDocuments } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES } from '#lib/server/documents/types.ts';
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
	const status = evaluate(requirement, latest, localDate(new Date()), settings.warnDays);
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
			allowNotApplicable: !item && requirement.allowNotApplicable === true
		},
		status: { state: current.state, detail: current.detail },
		needsReason: previous?.state === 'verified',
		defaults: {
			state: previous?.state ?? 'verified',
			verifier: settings.trainerName,
			verifierMember: settings.trainerMember,
			today: localDate(new Date())
		},
		states: Object.entries(VERIFICATION_STATES).map(([value, label]) => ({ value, label })),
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
			verifier: str(data, 'verifier'),
			verifierMember: str(data, 'verifierMember'),
			method: str(data, 'method') as Method | '',
			verifiedOn: optional(str(data, 'verifiedOn')),
			valueNumber: number === '' ? null : Number(number),
			valueDate: optional(str(data, 'valueDate')),
			expiresOn: optional(str(data, 'expiresOn')),
			notes: str(data, 'notes'),
			reason: str(data, 'reason'),
			documentIds: data.getAll('documentIds').map(String)
		};
		try {
			recordVerification(db, pack, candidate.id, input, locals.owner!, new Date(), localDate(new Date()));
		} catch (err) {
			if (err instanceof VerificationError) return fail(400, { error: err.message, values: input });
			throw err;
		}
		redirect(303, `/candidates/${candidate.id}#${requirement.id}`);
	}
};

import { error, fail, redirect } from '@sveltejs/kit';
import { app, findPack } from '#lib/server/context.ts';
import { getEnrollment } from '#lib/server/courses/enrollments.ts';
import { personDocuments } from '#lib/server/courses/proof.ts';
import { enrollmentView, evaluationContext } from '#lib/server/courses/view.ts';
import {
	METHODS,
	VERIFICATION_STATES,
	VerificationError,
	checkedTooEarly,
	dateLabel,
	evidenceFor,
	history,
	latestVerifications,
	proofMethod,
	recordWithUploads,
	startingValues,
	type Method
} from '#lib/server/courses/verifications.ts';
import { DocumentError } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES, suggestDocumentType } from '#lib/server/documents/types.ts';
import { getSettings } from '#lib/server/settings.ts';
import { localDate } from '#lib/server/standards/dates.ts';
import { evaluate, type VerificationState } from '#lib/server/standards/evaluate.ts';
import { findRequirement, isMeasured } from '#lib/server/standards/pack.ts';
import { hoursText } from '#lib/server/standards/training.ts';
import type { Actions, PageServerLoad } from './$types';
import { areaText } from '#lib/server/forms.ts';

function resolve(enrollmentId: string, requirementId: string) {
	const { db } = app();
	const candidate = getEnrollment(db, enrollmentId) ?? error(404, 'Course not found');
	const view = enrollmentView(db, candidate, findPack);
	if (!('pack' in view)) error(409, 'The standards pack for this course is not installed');
	const found = findRequirement(view.pack, requirementId);
	if (!found || !found.requirement.tracks.includes(candidate.track)) error(404, 'Requirement not found for this course');
	// These come from the training log and cannot be ticked off by hand.
	if (isMeasured(found.requirement.rule)) redirect(303, `/training?course=${candidate.id}`);
	return { db, candidate, pack: view.pack, ...found };
}

export const load: PageServerLoad = ({ params }) => {
	const { db, candidate, pack, requirement, item } = resolve(params.id, params.requirementId);
	const settings = getSettings(db);
	const today = localDate(new Date());
	const latest = latestVerifications(db, candidate.id);
	const status = evaluate(requirement, latest, today, settings.warnDays, evaluationContext(db, candidate));
	const current = item ? status.items!.find((i) => i.id === item.id)! : status;
	const rule = item ? ({ kind: 'confirm' } as const) : requirement.rule;
	const previous = latest.get(params.requirementId);
	const verified = previous?.state === 'verified' ? previous : undefined;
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
		needsReason: verified !== undefined,
		dateLabel: dateLabel(rule),
		// Saved before the two dates were checked against each other. The record stays; the form points it out.
		reversed: verified && checkedTooEarly(verified) ? { label: dateLabel(rule), date: verified.valueDate, checked: verified.verifiedOn } : null,
		defaults: {
			...startingValues(previous, requirement, item, today),
			proofMethod: proofMethod(requirement, item),
			// A change keeps the proof already accepted. Files on a record that was not accepted must be chosen again.
			documentIds: verified ? evidenceFor(db, verified.id).map((d) => d.id) : [],
			docType: suggestDocumentType(params.requirementId),
			today
		},
		states: Object.entries(VERIFICATION_STATES).map(([value, label]) => ({ value, label })),
		documentTypes: Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label })),
		methods: Object.entries(METHODS).map(([value, label]) => ({ value, label })),
		documents: personDocuments(db, candidate.personId, findPack),
		history: history(db, candidate.id, [params.requirementId]).map((h) => ({
			...h,
			valueTime: h.valueMinutes === null ? null : hoursText(h.valueMinutes),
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
		// Goes back to the form as it was sent, blanks included, so that a field the trainer emptied does not fill up again.
		const values = {
			state: str(data, 'state') as VerificationState,
			method: str(data, 'method') as Method | '',
			conductedBy: str(data, 'conductedBy'),
			conductedByMember: str(data, 'conductedByMember'),
			verifiedOn: str(data, 'verifiedOn'),
			valueNumber: str(data, 'valueNumber'),
			valueHours: str(data, 'valueHours'),
			valueDate: str(data, 'valueDate'),
			expiresOn: str(data, 'expiresOn'),
			notes: areaText(data, 'notes').trim(),
			reason: str(data, 'reason'),
			docType: str(data, 'docType'),
			documentIds: data.getAll('documentIds').map(String)
		};
		const input = {
			...values,
			requirementId: params.requirementId,
			verifiedOn: optional(values.verifiedOn),
			valueNumber: values.valueNumber === '' ? null : Number(values.valueNumber),
			valueDate: optional(values.valueDate),
			expiresOn: optional(values.expiresOn)
		};
		const settings = getSettings(db);
		const actor = { user: locals.owner!, trainerName: settings.trainerName, trainerMember: settings.trainerMember };
		const rejected = { values, filesSent: data.getAll('files').some((f) => f instanceof File && f.size > 0) };
		try {
			await recordWithUploads(
				db,
				app().docsDir,
				pack,
				candidate.id,
				input,
				data,
				{ docType: values.docType, note: `Evidence for ${requirement.label}`, personId: candidate.personId },
				actor,
				new Date(),
				localDate(new Date())
			);
		} catch (err) {
			if (err instanceof VerificationError) return fail(400, { ...rejected, error: err.message, field: err.field ?? null });
			if (err instanceof DocumentError) return fail(400, { ...rejected, error: err.message, field: 'files' as const });
			throw err;
		}
		redirect(303, `/courses/${candidate.id}?saved=${params.requirementId}#${requirement.id}`);
	}
};

import { error, fail } from '@sveltejs/kit';
import { app, findPack } from '#lib/server/context.ts';
import { bringListMessage, communications, itemsFor, markCommunicated } from '#lib/server/courses/bringlist.ts';
import {
	ENROLLMENT_STATUSES,
	EnrollmentError,
	currentStandards,
	getEnrollment,
	listEnrollments,
	setEnrollmentStatus,
	type Enrollment
} from '#lib/server/courses/enrollments.ts';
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
} from '#lib/server/courses/iec.ts';
import { personDocuments } from '#lib/server/courses/proof.ts';
import { enrollmentView } from '#lib/server/courses/view.ts';
import { documentTypeChoices } from '#lib/server/documents/listing.ts';
import { DocumentError } from '#lib/server/documents/store.ts';
import { saveUploads, uploadForPerson } from '#lib/server/documents/upload.ts';
import { localDate } from '#lib/server/standards/dates.ts';
import { enrollmentProgress } from '#lib/server/presentations/coverage.ts';
import { getSettings } from '#lib/server/settings.ts';
import { TRACK_LABELS, findRequirement, requirementsFor, type LoadedPack } from '#lib/server/standards/pack.ts';
import { hoursTable, type LogKind } from '#lib/server/standards/training.ts';
import { describeRecord, latestVerifications } from '#lib/server/courses/verifications.ts';
import { PHASES_FOR, listEntries, logFacts } from '#lib/server/training/log.ts';
import { hoursView } from '#lib/server/training/view.ts';
import type { Actions, PageServerLoad } from './$types';

const load404 = (id: string) => getEnrollment(app().db, id) ?? error(404, 'Course not found');

function actorFor(owner: string) {
	const { trainerName, trainerMember } = getSettings(app().db);
	return { user: owner, trainerName, trainerMember };
}

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

function iecPanel(enrollmentId: string, summary: Parameters<typeof closure>[2] | null) {
	const { db, submissionForms } = app();
	const status = iecStatus(db, enrollmentId);
	return {
		current: status.current && { ...status.current, label: IEC_STATES[status.current.state] },
		history: status.history.map((h) => ({ ...h, label: IEC_STATES[h.state] })),
		closure: summary ? closure(db, enrollmentId, summary, status) : null,
		submissions: listSubmissions(db, enrollmentId),
		forms: submissionForms,
		states: Object.entries(IEC_STATES).map(([value, label]) => ({ value, label })),
		folderOpen: status.current?.state === 'completed'
	};
}

/** Hours by category, and which requirements are measured from the log rather than verified by hand. */
function trainingPanel(enrollment: Enrollment, pack: LoadedPack | null) {
	const { db } = app();
	const latest = latestVerifications(db, enrollment.id);
	const measured: Record<string, LogKind> = {};
	const completed: Record<string, string> = {};
	for (const { id, rule } of pack ? requirementsFor(pack, enrollment.track) : []) {
		if (rule.kind === 'log_hours') measured[id] = id === 'iec.supervised_hours' ? 'external_total' : 'session';
		if (rule.kind === 'log_activities') measured[id] = 'activity';
		if (rule.kind === 'log_evaluations') measured[id] = 'evaluation';
		const record = latest.get(id);
		if (rule.kind === 'completed_on' && record?.state === 'verified' && record.valueDate) completed[rule.hoursCategory] = record.valueDate;
	}
	return {
		hours: hoursView(hoursTable(logFacts(db, enrollment.id), PHASES_FOR[enrollment.track]), completed),
		measured,
		waiting: listEntries(db, { enrollmentId: enrollment.id, state: 'pending' }).length
	};
}

/** What was just recorded, read back from its record, to show beside its requirement. */
function justSaved(enrollmentId: string, pack: LoadedPack | null, id: string | null) {
	const record = id && latestVerifications(app().db, enrollmentId).get(id);
	const found = pack && id ? findRequirement(pack, id) : undefined;
	if (!record || !found) return null;
	const { requirement, item } = found;
	const text = describeRecord(item ? { kind: 'confirm' } : requirement.rule, record);
	return { requirementId: requirement.id, text: item ? `${item.label}: ${text}` : text };
}

export const load: PageServerLoad = ({ params, url }) => {
	const { db, bringList, presentations } = app();
	const enrollment = load404(params.id);
	const view = enrollmentView(db, enrollment, findPack);
	const items = itemsFor(bringList, enrollment.track);
	const decision = currentStandards(db, enrollment.id);
	return {
		course: { ...enrollment, trackLabel: TRACK_LABELS[enrollment.track], statusLabel: ENROLLMENT_STATUSES[enrollment.status] },
		missingPack: 'missing' in view ? view.missing : null,
		summary: 'summary' in view ? view.summary : null,
		saved: justSaved(enrollment.id, 'pack' in view ? view.pack : null, url.searchParams.get('saved')),
		training: trainingPanel(enrollment, 'pack' in view ? view.pack : null),
		iec: enrollment.track === 'iec' ? iecPanel(enrollment.id, 'summary' in view ? view.summary : null) : null,
		today: localDate(new Date()),
		standards: decision && {
			...decision,
			title: 'pack' in view ? view.pack.title : decision.packId,
			draft: 'pack' in view && view.pack.review.status === 'draft',
			effectiveDate: 'pack' in view ? view.pack.effectiveDate : null
		},
		bring: {
			items: items.map((i) => i.label),
			message: bringListMessage(enrollment, items, getSettings(db).trainerName),
			sent: communications(db, enrollment.id)
		},
		otherCourses: listEnrollments(db, { personId: enrollment.personId })
			.filter((e) => e.id !== enrollment.id)
			.map((e) => ({ id: e.id, track: TRACK_LABELS[e.track], status: ENROLLMENT_STATUSES[e.status] })),
		presentations: enrollmentProgress(db, presentations.topics, enrollment),
		open: enrollment.status === 'preparing' || enrollment.status === 'in_training',
		documents: personDocuments(db, enrollment.personId, findPack),
		documentTypes: documentTypeChoices(),
		statuses: Object.entries(ENROLLMENT_STATUSES).map(([value, label]) => ({ value, label }))
	};
};

export const actions: Actions = {
	status: async ({ params, request }) => {
		load404(params.id);
		const data = await request.formData();
		try {
			setEnrollmentStatus(app().db, params.id, text(data, 'status'), new Date());
		} catch (err) {
			if (err instanceof EnrollmentError) return fail(400, { statusError: err.message });
			throw err;
		}
		return { statusSaved: true };
	},

	upload: async ({ params, request, locals }) => {
		const enrollment = load404(params.id);
		const result = await uploadForPerson(app().db, app().docsDir, await request.formData(), enrollment.personId, locals.owner!, new Date());
		return 'uploadError' in result ? fail(400, result) : result;
	},

	iecState: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		const progress = { state: text(data, 'state') as IecState, onDate: text(data, 'onDate'), notes: text(data, 'notes') };
		try {
			recordIecState(
				app().db,
				params.id,
				progress,
				actorFor(locals.owner!),
				new Date(),
				localDate(new Date())
			);
		} catch (err) {
			if (err instanceof IecError) return fail(400, { iecError: err.message, progress });
			throw err;
		}
		return { iecSaved: true };
	},

	folder: async ({ params, request, locals }) => {
		const enrollment = load404(params.id);
		const data = await request.formData();
		if (iecStatus(app().db, params.id).current?.state !== 'completed') return fail(400, { folderError: 'Capture the folder after the IEC is completed.' });
		try {
			const ids = await saveUploads(
				app().db,
				app().docsDir,
				data,
				'files',
				{ docType: 'record_folder', note: 'Completed record folder', uploader: locals.owner!, personId: enrollment.personId },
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
		const enrollment = load404(params.id);
		const data = await request.formData();
		const submission = { formName: text(data, 'formName'), otherName: text(data, 'otherName'), submittedOn: text(data, 'submittedOn'), notes: text(data, 'notes') };
		const formName = submission.formName === '__other' ? submission.otherName : submission.formName;
		// Check the cheap fields first so a rejected submission does not leave its photos behind.
		if (!formName) return fail(400, { submitError: 'Enter the form name.', submission });
		if (!submission.submittedOn) return fail(400, { submitError: 'Enter the submission date.', submission });
		try {
			const ids = await saveUploads(
				app().db,
				app().docsDir,
				data,
				'files',
				{ docType: 'submitted_form', note: `Submitted: ${formName}`, uploader: locals.owner!, personId: enrollment.personId },
				new Date()
			);
			addSubmission(
				app().db,
				params.id,
				{ formName, submittedOn: submission.submittedOn, notes: submission.notes, documentIds: ids },
				actorFor(locals.owner!),
				new Date(),
				localDate(new Date())
			);
		} catch (err) {
			if (err instanceof IecError || err instanceof DocumentError) return fail(400, { submitError: err.message, submission });
			throw err;
		}
		return { submitted: formName };
	},

	processed: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		const processed = { submissionId: text(data, 'submissionId'), processedOn: text(data, 'processedOn'), reference: text(data, 'reference') };
		try {
			markProcessed(
				app().db,
				params.id,
				processed.submissionId,
				processed,
				actorFor(locals.owner!),
				new Date(),
				localDate(new Date())
			);
		} catch (err) {
			if (err instanceof IecError) return fail(400, { processedError: err.message, processed });
			throw err;
		}
		return { processedSaved: true };
	},

	communicated: ({ params, locals }) => {
		const enrollment = load404(params.id);
		markCommunicated(app().db, enrollment.id, itemsFor(app().bringList, enrollment.track), locals.owner!, new Date());
		return { communicated: true };
	}
};

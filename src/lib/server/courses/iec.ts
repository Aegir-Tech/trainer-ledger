import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { citedDocuments, type CitedDocument } from '../documents/store.ts';
import { isIsoDate } from '../standards/dates.ts';
import type { Track } from '../standards/pack.ts';
import { listEntries, sameMember } from '../training/log.ts';
import { getEnrollment } from './enrollments.ts';
import type { CourseSummary } from './summary.ts';
import { latestVerifications, type Actor } from './verifications.ts';

export const IEC_STATES = {
	scheduled: 'IEC scheduled',
	in_progress: 'IEC in progress',
	additional_development: 'Additional development required',
	completed: 'IEC completed'
} as const;
export type IecState = keyof typeof IEC_STATES;

/** A problem with the input the user can fix; its message is safe to show. */
export class IecError extends Error {}
const fail = (message: string): never => {
	throw new IecError(message);
};

export interface IecRecord {
	id: string;
	state: IecState;
	onDate: string;
	evaluator: string;
	evaluatorMember: string;
	notes: string;
	recordedAt: string;
	recordedBy: string;
}

export interface IecStatus {
	current: IecRecord | null;
	/** The first date the IEC was in progress, for the attendance window. */
	startedOn: string | null;
	history: IecRecord[];
}

function iecEnrollment(db: DatabaseSync, enrollmentId: string) {
	const c = getEnrollment(db, enrollmentId) ?? fail('Course not found.');
	if (c.track !== 'iec') fail('IEC records are for incoming IEC candidates.');
	return c;
}

function checkDate(value: string, label: string, today: string) {
	if (!isIsoDate(value)) fail(`Enter the ${label}.`);
	if (value > today) fail(`The ${label} cannot be in the future.`);
}

/** Appends a lifecycle record. You are the evaluating instructor for a local IEC, taken from Settings. */
export function recordIecState(
	db: DatabaseSync,
	enrollmentId: string,
	input: { state: IecState; onDate: string; notes: string },
	actor: Actor,
	now: Date,
	today: string
): void {
	iecEnrollment(db, enrollmentId);
	if (!Object.hasOwn(IEC_STATES, input.state)) fail('Choose an IEC state.');
	if (input.state === 'scheduled') {
		if (!isIsoDate(input.onDate)) fail('Enter the date.');
	} else checkDate(input.onDate, 'date', today);
	const evaluator = actor.trainerName.trim() || fail('Add your name in Settings first: you are recorded as the evaluator.');
	if ((input.state === 'completed' || input.state === 'additional_development') && !iecStatus(db, enrollmentId).startedOn) {
		fail('Record the IEC as in progress before its outcome.');
	}
	if (input.notes.length > 1000) fail('Notes are limited to 1000 characters.');
	db.prepare(
		`INSERT INTO iec_records (id, enrollment_id, state, on_date, evaluator, evaluator_member, notes, recorded_at, recorded_by)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
	).run(randomUUID(), enrollmentId, input.state, input.onDate, evaluator, actor.trainerMember.trim(), input.notes.trim(), now.toISOString(), actor.user);
}

export function iecStatus(db: DatabaseSync, enrollmentId: string): IecStatus {
	const rows = db
		.prepare('SELECT * FROM iec_records WHERE enrollment_id = ? ORDER BY recorded_at DESC, rowid DESC')
		.all(enrollmentId) as {
		id: string;
		state: IecState;
		on_date: string;
		evaluator: string;
		evaluator_member: string;
		notes: string;
		recorded_at: string;
		recorded_by: string;
	}[];
	const history = rows.map((r) => ({
		id: r.id,
		state: r.state,
		onDate: r.on_date,
		evaluator: r.evaluator,
		evaluatorMember: r.evaluator_member,
		notes: r.notes,
		recordedAt: r.recorded_at,
		recordedBy: r.recorded_by
	}));
	const started = history.filter((h) => h.state === 'in_progress').map((h) => h.onDate).sort();
	return { current: history[0] ?? null, startedOn: started[0] ?? null, history };
}

export interface Submission {
	id: string;
	formName: string;
	submittedOn: string;
	submittedBy: string;
	notes: string;
	processedOn: string | null;
	processedReference: string;
	processedBy: string;
	documents: CitedDocument[];
}

/** Records a form sent to the agency, with the photos or scans of what was sent. */
export function addSubmission(
	db: DatabaseSync,
	enrollmentId: string,
	input: { formName: string; submittedOn: string; notes: string; documentIds: string[] },
	actor: Actor,
	now: Date,
	today: string
): string {
	getEnrollment(db, enrollmentId) ?? fail('Course not found.');
	const formName = input.formName.trim();
	if (!formName || formName.length > 120) fail('Enter the form name.');
	checkDate(input.submittedOn, 'submission date', today);
	const docs = [...new Set(input.documentIds)];
	if (docs.length === 0) fail('Add a photo or scan of what was submitted.');
	const owns = db.prepare('SELECT 1 FROM documents d JOIN enrollments e ON e.person_id = d.person_id WHERE d.id = ? AND e.id = ?');
	for (const id of docs) if (!owns.get(id, enrollmentId)) fail('Submitted document not found for this person.');
	const id = randomUUID();
	db.exec('BEGIN');
	try {
		db.prepare(
			`INSERT INTO submissions (id, enrollment_id, form_name, submitted_on, submitted_by, notes, recorded_at, recorded_by)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
		).run(id, enrollmentId, formName, input.submittedOn, actor.trainerName.trim() || actor.user, input.notes.trim(), now.toISOString(), actor.user);
		const link = db.prepare('INSERT INTO submission_documents (submission_id, document_id) VALUES (?, ?)');
		for (const doc of docs) link.run(id, doc);
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
	return id;
}

/** Records that the agency processed a submission. Set once. */
export function markProcessed(
	db: DatabaseSync,
	enrollmentId: string,
	submissionId: string,
	input: { processedOn: string; reference: string },
	actor: Actor,
	now: Date,
	today: string
): void {
	const row = db.prepare('SELECT processed_on FROM submissions WHERE id = ? AND enrollment_id = ?').get(submissionId, enrollmentId) as
		| { processed_on: string | null }
		| undefined;
	if (!row) fail('Submission not found.');
	if (row!.processed_on) fail('This submission is already marked processed.');
	checkDate(input.processedOn, 'processed date', today);
	db.prepare('UPDATE submissions SET processed_on = ?, processed_reference = ?, processed_by = ?, processed_recorded_at = ? WHERE id = ?').run(
		input.processedOn,
		input.reference.trim().slice(0, 120),
		actor.user,
		now.toISOString(),
		submissionId
	);
}

export function listSubmissions(db: DatabaseSync, enrollmentId: string): Submission[] {
	const rows = db
		.prepare('SELECT * FROM submissions WHERE enrollment_id = ? ORDER BY submitted_on DESC, recorded_at DESC')
		.all(enrollmentId) as {
		id: string;
		form_name: string;
		submitted_on: string;
		submitted_by: string;
		notes: string;
		processed_on: string | null;
		processed_reference: string;
		processed_by: string;
	}[];
	return rows.map((r) => ({
		id: r.id,
		formName: r.form_name,
		submittedOn: r.submitted_on,
		submittedBy: r.submitted_by,
		notes: r.notes,
		processedOn: r.processed_on,
		processedReference: r.processed_reference,
		processedBy: r.processed_by,
		documents: citedDocuments(db, 'submission_documents', r.id)
	}));
}

export interface Closure {
	complete: boolean;
	items: { label: string; done: boolean; detail: string }[];
	agency: string;
}

/** The files that count as each course's completed record folder: those captured since its IEC was recorded as completed. */
export const folderPhotos = (db: DatabaseSync) =>
	db
		.prepare(
			`SELECT d.id AS documentId, e.id AS enrollmentId, e.track
			 FROM enrollments e
			 JOIN iec_records r ON r.id = (SELECT n.id FROM iec_records n WHERE n.enrollment_id = e.id ORDER BY n.recorded_at DESC, n.rowid DESC LIMIT 1)
			 JOIN documents d ON d.person_id = e.person_id AND d.doc_type = 'record_folder' AND d.status <> 'superseded' AND d.uploaded_at >= r.recorded_at
			 WHERE r.state = 'completed'`
		)
		.all() as unknown as { documentId: string; enrollmentId: string; track: Track }[];

/** Whether the IEC was evaluated by someone other than the IDC trainer, whichever was recorded first or corrected since. */
function independence(db: DatabaseSync, enrollmentId: string, iec: IecStatus) {
	const label = 'IEC evaluated by someone other than the IDC trainer';
	const idc = latestVerifications(db, enrollmentId).get('iec.idc_completion');
	const evaluators = listEntries(db, { enrollmentId, kind: 'evaluation' })
		.filter((e) => e.state !== 'void' && e.phase === 'iec')
		.map((e) => ({ name: e.professional, member: e.professionalMember }));
	if (iec.current) evaluators.push({ name: iec.current.evaluator, member: iec.current.evaluatorMember });
	if (idc?.state !== 'verified' || evaluators.length === 0) return { label, done: false, detail: 'After both are recorded' };
	const clash = evaluators.find((e) =>
		e.member ? sameMember(e.member, idc.conductedByMember) : e.name.toLowerCase() === idc.conductedBy.toLowerCase()
	);
	return clash
		? { label, done: false, detail: `${clash.name} is recorded for both the IDC and the IEC: check both records` }
		: { label, done: true, detail: `IDC by ${idc.conductedBy}` };
}

/** "IDC + IEC complete" is derived: every closure item must be done. Agency processing is reported separately. */
export function closure(db: DatabaseSync, enrollmentId: string, summary: CourseSummary, iec: IecStatus): Closure {
	const idc = summary.prerequisites.find((r) => r.id === 'iec.idc_completion');
	const idcDone = idc !== undefined && (idc.state === 'met' || idc.state === 'expiring');
	const completedAt = iec.current?.state === 'completed' ? iec.current.recordedAt : null;
	const folderDone = folderPhotos(db).some((f) => f.enrollmentId === enrollmentId);
	const submissions = listSubmissions(db, enrollmentId);
	const items = [
		{ label: 'IDC completion verified', done: idcDone, detail: idc?.detail ?? 'Not recorded' },
		{ label: 'IEC completed', done: completedAt !== null, detail: iec.current ? IEC_STATES[iec.current.state] : 'Not started' },
		{
			label: 'Completed record folder captured',
			done: folderDone,
			detail: folderDone ? 'Captured' : completedAt ? 'Photograph the completed folder' : 'After the IEC is completed'
		},
		{ label: 'Prerequisites and paperwork satisfied', done: summary.outstanding === 0, detail: `${summary.outstanding} outstanding` },
		{ label: 'Forms submitted to the agency', done: submissions.length > 0, detail: submissions.length ? `${submissions.length} submitted` : 'None yet' },
		{
			label: 'Training hours and evaluations',
			done: summary.training.length > 0 && summary.trainingOutstanding === 0,
			detail: summary.training.length ? `${summary.trainingOutstanding} outstanding` : "This course's standards pack has no training requirements to measure against"
		},
		independence(db, enrollmentId, iec)
	];
	const processed = submissions.length > 0 && submissions.every((s) => s.processedOn);
	return {
		complete: items.every((i) => i.done),
		items,
		agency: submissions.length === 0 ? 'Not submitted' : processed ? 'Processed by the agency' : 'Submitted, awaiting agency processing'
	};
}

/** Loads the trainer's list of forms sent to the agency (local content). */
export function loadSubmissionForms(file: string): string[] {
	const raw = JSON.parse(readFileSync(file, 'utf8'));
	const valid = raw?.format === 1 && Array.isArray(raw.forms) && raw.forms.every((f: unknown) => typeof f === 'string' && f.length > 0);
	if (!valid) throw new Error(`${file}: the submission forms list must be {"format": 1, "forms": ["…"]}.`);
	return raw.forms;
}

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { citedDocuments } from '../documents/store.ts';
import { readUploads, storeUploads } from '../documents/upload.ts';
import { isIsoDate } from '../standards/dates.ts';
import type { Latest, VerificationState } from '../standards/evaluate.ts';
import { findRequirement, isMeasured, type Item, type LoadedPack, type MeasuredRule, type Requirement, type Rule } from '../standards/pack.ts';
import { hoursText, hoursValue, parseHours } from '../standards/training.ts';
import { getEnrollment } from './enrollments.ts';

export const VERIFICATION_STATES: Record<VerificationState, string> = {
	pending: 'Not received',
	received: 'Received',
	verified: 'Verified',
	requires_correction: 'Needs correction',
	not_applicable: 'Not applicable'
};

export const METHODS = {
	reviewed_original: 'Reviewed the original document',
	paper_signoff: 'Paper sign-off by the verifier',
	external_record: 'Record from another trainer or agency'
} as const;
export type Method = keyof typeof METHODS;

/** A problem with the input the user can fix; its message is safe to show, beside the form field it is about when there is one. */
export class VerificationError extends Error {
	readonly field?: VerificationField;
	constructor(message: string, field?: VerificationField) {
		super(message);
		this.field = field;
	}
}
export type VerificationField = Exclude<keyof VerificationInput, 'requirementId' | 'documentIds'> | 'files';

/** Who is recording: the signed-in user and the instructor identity from Settings, who is always the verifier. */
export interface Actor {
	user: string;
	trainerName: string;
	trainerMember: string;
}

export interface VerificationInput {
	requirementId: string;
	state: VerificationState;
	method: Method | '';
	/** For a record from another trainer or agency: who conducted it. */
	conductedBy: string;
	conductedByMember: string;
	verifiedOn: string | null;
	valueNumber: number | null;
	/** Hours underwater as entered, such as "25.5". */
	valueHours?: string;
	valueDate: string | null;
	expiresOn: string | null;
	notes: string;
	reason: string;
	documentIds: string[];
}

export interface VerificationRecord extends Latest {
	id: string;
	requirementId: string;
	packVersion: string;
	verifierMember: string;
	method: Method | '';
	conductedBy: string;
	conductedByMember: string;
	notes: string;
	reason: string;
	recordedAt: string;
	recordedBy: string;
	supersedesId: string | null;
}

interface Row {
	id: string;
	requirement_id: string;
	pack_version: string;
	state: VerificationState;
	value_number: number | null;
	value_minutes: number | null;
	value_date: string | null;
	expires_on: string | null;
	verifier: string;
	verifier_member: string;
	method: Method | '';
	verified_on: string | null;
	notes: string;
	reason: string;
	recorded_at: string;
	recorded_by: string;
	supersedes_id: string | null;
	conducted_by: string;
	conducted_by_member: string;
}

const toRecord = (r: Row): VerificationRecord => ({
	id: r.id,
	requirementId: r.requirement_id,
	packVersion: r.pack_version,
	state: r.state,
	valueNumber: r.value_number,
	valueMinutes: r.value_minutes,
	valueDate: r.value_date,
	expiresOn: r.expires_on,
	verifier: r.verifier,
	verifierMember: r.verifier_member,
	method: r.method,
	conductedBy: r.conducted_by,
	conductedByMember: r.conducted_by_member,
	verifiedOn: r.verified_on,
	notes: r.notes,
	reason: r.reason,
	recordedAt: r.recorded_at,
	recordedBy: r.recorded_by,
	supersedesId: r.supersedes_id
});

const fail = (message: string, field?: VerificationField): never => {
	throw new VerificationError(message, field);
};

/** The state a new record starts from. Proof verifies, so that is where it starts, unless the requirement was set aside. */
export const startingState = (previous?: Pick<VerificationRecord, 'state'>) => (previous?.state === 'not_applicable' ? previous.state : 'verified');

/** How proof was checked when nothing else is chosen: the document was reviewed, or it is another trainer's record. */
export const proofMethod = (requirement: Requirement, item?: Item): Method =>
	requirement.requireConductedBy && !item ? 'external_record' : 'reviewed_original';

/** What the form starts with, as text for its fields. */
export interface StartingValues {
	state: VerificationState;
	method: Method | '';
	conductedBy: string;
	conductedByMember: string;
	verifiedOn: string;
	valueNumber: string;
	valueHours: string;
	valueDate: string;
	expiresOn: string;
	notes: string;
}

/**
 * The current record back in the form, for changing it. Values and notes come only from a record that is still in the
 * state the form starts from, so nothing is brought back from a record that was not accepted or was replaced since. The
 * day of the check stays as saved, blank included, and the page says so: only the trainer knows whether they checked again.
 */
export function startingValues(previous: VerificationRecord | undefined, requirement: Requirement, item: Item | undefined, today: string): StartingValues {
	const state = startingState(previous);
	const saved = previous?.state === state ? previous : undefined;
	const text = (value: string | number | null | undefined) => String(value ?? '');
	return {
		state,
		method: saved?.method || (requirement.requireConductedBy && !item ? 'external_record' : ''),
		conductedBy: text(saved?.conductedBy),
		conductedByMember: text(saved?.conductedByMember),
		verifiedOn: saved?.state === 'verified' ? text(saved.verifiedOn) : today,
		valueNumber: text(saved?.valueNumber),
		valueHours: saved?.valueMinutes == null ? '' : hoursValue(saved.valueMinutes),
		valueDate: text(saved?.valueDate),
		expiresOn: text(saved?.expiresOn),
		notes: text(saved?.notes)
	};
}

/** Whether a record's own date is after the day it was checked, which cannot be: the date had not come yet. An expiry may be later. */
export const checkedTooEarly = (record: { valueDate: string | null; verifiedOn: string | null }) =>
	record.valueDate !== null && record.verifiedOn !== null && record.valueDate > record.verifiedOn;

/** What a rule calls its own date. */
export const dateLabel = (rule: Rule) => ('dateLabel' in rule ? rule.dateLabel : rule.kind === 'medical' ? 'Physician approval date' : '');

/** What a record holds, in one line, for telling the trainer what was just saved. */
export function describeRecord(rule: Rule, r: VerificationRecord): string {
	const number = rule.kind === 'min_number' ? `Number of ${rule.unit}` : 'Number of dives';
	const facts: [string, string | number | null][] = [
		[dateLabel(rule), r.valueDate],
		[number, r.valueNumber],
		['Underwater', r.valueMinutes === null ? null : hoursText(r.valueMinutes)],
		['Expires', r.expiresOn],
		['Proof checked on', r.verifiedOn]
	];
	return `Saved as ${VERIFICATION_STATES[r.state].toLowerCase()}. ${facts.flatMap(([label, value]) => (value === null ? [] : `${label}: ${value}.`)).join(' ')}`.trim();
}

const inSentence = (label: string) => (/^[A-Z][a-z]/.test(label) ? label[0].toLowerCase() + label.slice(1) : label);

/** Checks the values a verified record needs for its rule and returns only those values. */
function ruleValues(rule: Exclude<Rule, MeasuredRule>, input: VerificationInput, today: string) {
	const none = { valueNumber: null, valueMinutes: null, valueDate: null, expiresOn: null };
	switch (rule.kind) {
		case 'min_number':
			if (input.valueNumber === null || !Number.isFinite(input.valueNumber) || input.valueNumber < 0) {
				fail(`Enter the verified number of ${rule.unit}.`, 'valueNumber');
			}
			return { ...none, valueNumber: input.valueNumber };
		case 'logbook': {
			if (input.valueNumber === null || !Number.isInteger(input.valueNumber) || input.valueNumber < 0) fail('Enter the verified number of dives.', 'valueNumber');
			const hours = (input.valueHours ?? '').trim();
			const minutes = hours === '' ? null : parseHours(hours);
			if (minutes === undefined) fail('Enter the hours underwater as a number with up to two decimals.', 'valueHours');
			return { ...none, valueNumber: input.valueNumber, valueMinutes: minutes ?? null };
		}
		case 'months_since':
		case 'attend_within':
		case 'completed_on':
			if (!input.valueDate || !isIsoDate(input.valueDate)) fail(`Enter the ${inSentence(rule.dateLabel)}.`, 'valueDate');
			if (input.valueDate! > today) fail(`The ${inSentence(rule.dateLabel)} cannot be in the future.`, 'valueDate');
			return { ...none, valueDate: input.valueDate };
		case 'current_until':
			if (!input.expiresOn || !isIsoDate(input.expiresOn)) fail('Enter the expiration date from the credential.', 'expiresOn');
			return { ...none, expiresOn: input.expiresOn };
		case 'medical':
			if (!input.valueDate || !isIsoDate(input.valueDate)) fail('Enter the physician approval date from the form.', 'valueDate');
			if (input.valueDate! > today) fail('The approval date cannot be in the future.', 'valueDate');
			if (input.expiresOn && !isIsoDate(input.expiresOn)) fail('Enter the form expiry as a date or leave it blank.', 'expiresOn');
			return { ...none, valueDate: input.valueDate, expiresOn: input.expiresOn || null };
		case 'confirm':
		case 'all_items':
		case 'at_least_items':
			return none;
	}
}

/** Checks everything about a record before anything is stored, including the `uploads` new files still to come, and returns what to write. */
function checkVerification(db: DatabaseSync, pack: LoadedPack, enrollmentId: string, input: VerificationInput, actor: Actor, today: string, uploads: number) {
	const candidate = getEnrollment(db, enrollmentId) ?? fail('Course not found.');
	const found = findRequirement(pack, input.requirementId);
	if (!found || !found.requirement.tracks.includes(candidate.track)) fail('That requirement does not apply to this person.');
	const { requirement, item } = found!;
	if (!Object.hasOwn(VERIFICATION_STATES, input.state)) fail('Choose a state.', 'state');
	if (requirement.items && !item) fail('Verify each item individually.');
	const rule = item ? ({ kind: 'confirm' } as const) : requirement.rule;
	if (isMeasured(rule)) return fail('This is measured from the training log. Record and verify it there.');
	if (input.notes.length > 1000 || input.reason.length > 500 || input.conductedBy.length > 120 || input.conductedByMember.length > 40) {
		fail('Notes, reason or conducted-by details are too long.');
	}

	let values = { valueNumber: null as number | null, valueMinutes: null as number | null, valueDate: null as string | null, expiresOn: null as string | null };
	let verifier = '';
	let verifierMember = '';
	let method: Method | '' = '';
	let verifiedOn: string | null = null;
	let conductedBy = '';
	let conductedByMember = '';

	if (input.state === 'not_applicable') {
		if (item || !requirement.allowNotApplicable) fail('This requirement cannot be marked not applicable.', 'state');
		if (!input.notes.trim()) fail('Explain in the notes why it does not apply.', 'notes');
	}
	if (input.state === 'verified') {
		verifier = actor.trainerName.trim() || fail('Add your name in Settings before verifying: you are recorded as the verifier.');
		verifierMember = actor.trainerMember.trim();
		if (!input.verifiedOn || !isIsoDate(input.verifiedOn)) fail('Enter the verification date.', 'verifiedOn');
		if (input.verifiedOn! > today) fail('The verification date cannot be in the future.', 'verifiedOn');
		verifiedOn = input.verifiedOn;
		const proof = uploads + input.documentIds.length > 0;
		// Naming who conducted it says whose record it is.
		const theirs = input.conductedBy.trim() || input.conductedByMember.trim();
		method = input.method || (!proof ? '' : theirs ? 'external_record' : proofMethod(requirement, item));
		if (!Object.hasOwn(METHODS, method)) fail('Choose how it was verified.', 'method');
		if (requirement.requireConductedBy && method !== 'external_record') fail('This is done by another trainer: choose "Record from another trainer or agency".', 'method');
		if (method === 'external_record') {
			conductedBy = input.conductedBy.trim() || fail('Enter who conducted it.', 'conductedBy');
			conductedByMember = input.conductedByMember.trim() || fail('Enter the member number of who conducted it.', 'conductedByMember');
		}
		values = ruleValues(rule, input, today);
		if (checkedTooEarly({ valueDate: values.valueDate, verifiedOn })) {
			fail(`The ${inSentence(dateLabel(rule))} (${values.valueDate}) cannot be after the day you checked the proof (${verifiedOn}). Check that the two dates are not the wrong way round.`, 'valueDate');
		}
		if (requirement.requireEvidence && !proof) fail('Attach the document as evidence: upload a photo or choose an existing one.', 'files');
	}

	const docs = [...new Set(input.documentIds)];
	const owns = db.prepare('SELECT 1 FROM documents d JOIN enrollments e ON e.person_id = d.person_id WHERE d.id = ? AND e.id = ?');
	for (const docId of docs) if (!owns.get(docId, enrollmentId)) fail('Evidence document not found for this person.');

	const previous = latestVerifications(db, enrollmentId).get(input.requirementId);
	if (previous?.state === 'verified' && !input.reason.trim()) fail('Give a reason for changing a verified record.', 'reason');
	return { values, verifier, verifierMember, method, verifiedOn, conductedBy, conductedByMember, docs, previousId: previous?.id ?? null };
}

/**
 * Appends a verification record. Records are never edited: a change is a new record that names the one it
 * supersedes, and changing a verified record requires a reason. Evidence must be the person's own documents.
 */
export function recordVerification(
	db: DatabaseSync,
	pack: LoadedPack,
	enrollmentId: string,
	input: VerificationInput,
	actor: Actor,
	now: Date,
	today: string
): string {
	const { values, docs, ...checked } = checkVerification(db, pack, enrollmentId, input, actor, today, 0);
	const id = randomUUID();
	db.exec('BEGIN');
	try {
		db.prepare(
			`INSERT INTO verifications (id, enrollment_id, requirement_id, pack_id, pack_version, state, value_number, value_date, expires_on,
				verifier, verifier_member, method, verified_on, notes, reason, recorded_at, recorded_by, supersedes_id, conducted_by, conducted_by_member, value_minutes)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).run(
			id,
			enrollmentId,
			input.requirementId,
			pack.id,
			pack.version,
			input.state,
			values.valueNumber,
			values.valueDate,
			values.expiresOn,
			checked.verifier,
			checked.verifierMember,
			checked.method,
			checked.verifiedOn,
			input.notes.trim(),
			input.reason.trim(),
			now.toISOString(),
			actor.user,
			checked.previousId,
			checked.conductedBy,
			checked.conductedByMember,
			values.valueMinutes
		);
		const link = db.prepare('INSERT INTO verification_evidence (verification_id, document_id) VALUES (?, ?)');
		for (const docId of docs) link.run(id, docId);
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
	return id;
}

/**
 * Records a requirement together with the photos or scans in the form's `files`, which become its evidence. A rejected
 * record stores no file: nothing is awaited from the checks to the record, so no other request can come in between.
 */
export async function recordWithUploads(
	db: DatabaseSync,
	docsDir: string,
	pack: LoadedPack,
	enrollmentId: string,
	input: VerificationInput,
	form: FormData,
	upload: { docType: string; note: string; personId: string },
	actor: Actor,
	now: Date,
	today: string
): Promise<string> {
	const files = await readUploads(db, form, 'files', { ...upload, uploader: actor.user });
	checkVerification(db, pack, enrollmentId, input, actor, today, files.length);
	const documentIds = [...input.documentIds, ...storeUploads(db, docsDir, files, now)];
	return recordVerification(db, pack, enrollmentId, { ...input, documentIds }, actor, now, today);
}

/** The newest record per requirement or item id. */
export function latestVerifications(db: DatabaseSync, enrollmentId: string): Map<string, VerificationRecord> {
	const rows = db
		.prepare('SELECT * FROM verifications WHERE enrollment_id = ? ORDER BY recorded_at, rowid')
		.all(enrollmentId) as unknown as Row[];
	return new Map(rows.map((r) => [r.requirement_id, toRecord(r)]));
}

/** Every record for the given requirement/item ids, newest first. */
export function history(db: DatabaseSync, enrollmentId: string, ids: string[]): VerificationRecord[] {
	if (ids.length === 0) return [];
	const rows = db
		.prepare(
			`SELECT * FROM verifications WHERE enrollment_id = ? AND requirement_id IN (${ids.map(() => '?').join(', ')})
			 ORDER BY recorded_at DESC, rowid DESC`
		)
		.all(enrollmentId, ...ids) as unknown as Row[];
	return rows.map(toRecord);
}

export const evidenceFor = (db: DatabaseSync, verificationId: string) => citedDocuments(db, 'verification_evidence', verificationId);

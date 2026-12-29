import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isIsoDate } from '../standards/dates.ts';
import type { Latest, VerificationState } from '../standards/evaluate.ts';
import { findRequirement, type LoadedPack, type Rule } from '../standards/pack.ts';
import { getCandidate } from './candidates.ts';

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

/** A problem with the input the user can fix; its message is safe to show. */
export class VerificationError extends Error {}

export interface VerificationInput {
	requirementId: string;
	state: VerificationState;
	verifier: string;
	verifierMember: string;
	method: Method | '';
	verifiedOn: string | null;
	valueNumber: number | null;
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
}

const toRecord = (r: Row): VerificationRecord => ({
	id: r.id,
	requirementId: r.requirement_id,
	packVersion: r.pack_version,
	state: r.state,
	valueNumber: r.value_number,
	valueDate: r.value_date,
	expiresOn: r.expires_on,
	verifier: r.verifier,
	verifierMember: r.verifier_member,
	method: r.method,
	verifiedOn: r.verified_on,
	notes: r.notes,
	reason: r.reason,
	recordedAt: r.recorded_at,
	recordedBy: r.recorded_by,
	supersedesId: r.supersedes_id
});

const fail = (message: string): never => {
	throw new VerificationError(message);
};

/** Checks the values a verified record needs for its rule and returns only those values. */
function ruleValues(rule: Rule, input: VerificationInput, today: string) {
	const none = { valueNumber: null, valueDate: null, expiresOn: null };
	switch (rule.kind) {
		case 'min_number':
			if (input.valueNumber === null || !Number.isFinite(input.valueNumber) || input.valueNumber < 0) {
				fail(`Enter the verified number of ${rule.unit}.`);
			}
			return { ...none, valueNumber: input.valueNumber };
		case 'months_since':
			if (!input.valueDate || !isIsoDate(input.valueDate)) fail(`Enter the ${rule.dateLabel.toLowerCase()}.`);
			if (input.valueDate! > today) fail(`The ${rule.dateLabel.toLowerCase()} cannot be in the future.`);
			return { ...none, valueDate: input.valueDate };
		case 'current_until':
			if (!input.expiresOn || !isIsoDate(input.expiresOn)) fail('Enter the expiration date from the credential.');
			return { ...none, expiresOn: input.expiresOn };
		case 'medical':
			if (!input.valueDate || !isIsoDate(input.valueDate)) fail('Enter the physician approval date from the form.');
			if (input.valueDate! > today) fail('The approval date cannot be in the future.');
			if (input.expiresOn && !isIsoDate(input.expiresOn)) fail('Enter the form expiry as a date or leave it blank.');
			return { ...none, valueDate: input.valueDate, expiresOn: input.expiresOn || null };
		default:
			return none;
	}
}

/**
 * Appends a verification record. Records are never edited: a change is a new record that names the one it
 * supersedes, and changing a verified record requires a reason. Evidence must be the candidate's own documents.
 */
export function recordVerification(
	db: DatabaseSync,
	pack: LoadedPack,
	candidateId: string,
	input: VerificationInput,
	user: string,
	now: Date,
	today: string
): string {
	const candidate = getCandidate(db, candidateId) ?? fail('Candidate not found.');
	const found = findRequirement(pack, input.requirementId);
	if (!found || !found.requirement.tracks.includes(candidate.track)) fail('That requirement does not apply to this candidate.');
	const { requirement, item } = found!;
	if (!Object.hasOwn(VERIFICATION_STATES, input.state)) fail('Choose a state.');
	if (requirement.items && !item) fail('Verify each item individually.');
	if (input.notes.length > 1000 || input.reason.length > 500 || input.verifier.length > 120) fail('Notes, reason or verifier name is too long.');

	let values = { valueNumber: null as number | null, valueDate: null as string | null, expiresOn: null as string | null };
	let verifier = '';
	let verifierMember = '';
	let method: Method | '' = '';
	let verifiedOn: string | null = null;

	if (input.state === 'not_applicable') {
		if (item || !requirement.allowNotApplicable) fail('This requirement cannot be marked not applicable.');
		if (!input.notes.trim()) fail('Explain in the notes why it does not apply.');
	}
	if (input.state === 'verified') {
		verifier = input.verifier.trim() || fail("Enter the verifier's name.");
		verifierMember = input.verifierMember.trim();
		if (!input.verifiedOn || !isIsoDate(input.verifiedOn)) fail('Enter the verification date.');
		if (input.verifiedOn! > today) fail('The verification date cannot be in the future.');
		verifiedOn = input.verifiedOn;
		if (!Object.hasOwn(METHODS, input.method)) fail('Choose how it was verified.');
		method = input.method;
		values = ruleValues(item ? { kind: 'confirm' } : requirement.rule, input, today);
	}

	const docs = [...new Set(input.documentIds)];
	const owns = db.prepare('SELECT 1 FROM documents WHERE id = ? AND candidate_id = ?');
	for (const docId of docs) if (!owns.get(docId, candidateId)) fail('Evidence document not found for this candidate.');

	const previous = latestVerifications(db, candidateId).get(input.requirementId);
	if (previous?.state === 'verified' && !input.reason.trim()) fail('Give a reason for changing a verified record.');

	const id = randomUUID();
	db.exec('BEGIN');
	try {
		db.prepare(
			`INSERT INTO verifications (id, candidate_id, requirement_id, pack_id, pack_version, state, value_number, value_date, expires_on,
				verifier, verifier_member, method, verified_on, notes, reason, recorded_at, recorded_by, supersedes_id)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).run(
			id,
			candidateId,
			input.requirementId,
			pack.id,
			pack.version,
			input.state,
			values.valueNumber,
			values.valueDate,
			values.expiresOn,
			verifier,
			verifierMember,
			method,
			verifiedOn,
			input.notes.trim(),
			input.reason.trim(),
			now.toISOString(),
			user,
			previous?.id ?? null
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

/** The newest record per requirement or item id. */
export function latestVerifications(db: DatabaseSync, candidateId: string): Map<string, VerificationRecord> {
	const rows = db
		.prepare('SELECT * FROM verifications WHERE candidate_id = ? ORDER BY recorded_at, rowid')
		.all(candidateId) as unknown as Row[];
	return new Map(rows.map((r) => [r.requirement_id, toRecord(r)]));
}

/** Every record for the given requirement/item ids, newest first. */
export function history(db: DatabaseSync, candidateId: string, ids: string[]): VerificationRecord[] {
	if (ids.length === 0) return [];
	const rows = db
		.prepare(
			`SELECT * FROM verifications WHERE candidate_id = ? AND requirement_id IN (${ids.map(() => '?').join(', ')})
			 ORDER BY recorded_at DESC, rowid DESC`
		)
		.all(candidateId, ...ids) as unknown as Row[];
	return rows.map(toRecord);
}

export function evidenceFor(db: DatabaseSync, verificationId: string): { id: string; originalName: string }[] {
	return db
		.prepare(
			`SELECT d.id, d.original_name AS originalName FROM verification_evidence e JOIN documents d ON d.id = e.document_id
			 WHERE e.verification_id = ? ORDER BY d.original_name`
		)
		.all(verificationId) as { id: string; originalName: string }[];
}

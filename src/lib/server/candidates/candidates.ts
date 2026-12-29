import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { isTrack, type LoadedPack, type Track } from '../standards/pack.ts';

export const CANDIDATE_STATUSES = {
	preparing: 'Preparing',
	in_training: 'In training',
	completed: 'Completed',
	withdrawn: 'Withdrawn'
} as const;
export type CandidateStatus = keyof typeof CANDIDATE_STATUSES;
export const isCandidateStatus = (v: string): v is CandidateStatus => Object.hasOwn(CANDIDATE_STATUSES, v);

/** A problem with the input the user can fix; its message is safe to show. */
export class CandidateError extends Error {}

export interface Candidate {
	id: string;
	fullName: string;
	email: string;
	phone: string;
	memberNumber: string;
	track: Track;
	status: CandidateStatus;
	notes: string;
	createdAt: string;
	updatedAt: string;
}

export interface CandidateInput {
	fullName: string;
	email: string;
	phone: string;
	memberNumber: string;
	track: string;
	notes: string;
}

export interface StandardsDecision {
	packId: string;
	packVersion: string;
	packSha256: string;
	decidedAt: string;
	decidedBy: string;
	reason: string;
}

interface Row {
	id: string;
	full_name: string;
	email: string;
	phone: string;
	member_number: string;
	track: Track;
	status: CandidateStatus;
	notes: string;
	created_at: string;
	updated_at: string;
}

const toCandidate = (r: Row): Candidate => ({
	id: r.id,
	fullName: r.full_name,
	email: r.email,
	phone: r.phone,
	memberNumber: r.member_number,
	track: r.track,
	status: r.status,
	notes: r.notes,
	createdAt: r.created_at,
	updatedAt: r.updated_at
});

function clean(input: CandidateInput) {
	const fullName = input.fullName.trim();
	const email = input.email.trim();
	if (!fullName || fullName.length > 120) throw new CandidateError('Enter a name of up to 120 characters.');
	if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new CandidateError('Enter a valid email address or leave it blank.');
	if (input.phone.trim().length > 40 || input.memberNumber.trim().length > 40) throw new CandidateError('Phone and member number are limited to 40 characters.');
	if (!isTrack(input.track)) throw new CandidateError('Choose the DMC, IDC or incoming IEC track.');
	if (input.notes.length > 2000) throw new CandidateError('Notes are limited to 2000 characters.');
	return { fullName, email, phone: input.phone.trim(), memberNumber: input.memberNumber.trim(), track: input.track, notes: input.notes.trim() };
}

/** Creates a candidate and records which standards pack applies, in one transaction. */
export function createCandidate(db: DatabaseSync, pack: LoadedPack, input: CandidateInput, user: string, now: Date): Candidate {
	const c = clean(input);
	const id = randomUUID();
	const at = now.toISOString();
	db.exec('BEGIN');
	try {
		db.prepare(
			`INSERT INTO candidates (id, full_name, email, phone, member_number, track, notes, created_at, updated_at)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).run(id, c.fullName, c.email, c.phone, c.memberNumber, c.track, c.notes, at, at);
		db.prepare(
			`INSERT INTO candidate_standards (candidate_id, pack_id, pack_version, pack_sha256, decided_at, decided_by, reason)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`
		).run(id, pack.id, pack.version, pack.sha256, at, user, 'Assigned when the candidate was created');
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
	return getCandidate(db, id)!;
}

export function updateCandidate(db: DatabaseSync, id: string, input: CandidateInput & { status: string }, now: Date): void {
	const existing = getCandidate(db, id);
	if (!existing) throw new CandidateError('Candidate not found.');
	const c = clean({ ...input, track: existing.track });
	if (!isCandidateStatus(input.status)) throw new CandidateError('Choose a valid status.');
	db.prepare(
		`UPDATE candidates SET full_name = ?, email = ?, phone = ?, member_number = ?, status = ?, notes = ?, updated_at = ? WHERE id = ?`
	).run(c.fullName, c.email, c.phone, c.memberNumber, input.status, c.notes, now.toISOString(), id);
}

export function getCandidate(db: DatabaseSync, id: string): Candidate | undefined {
	const row = db.prepare('SELECT * FROM candidates WHERE id = ?').get(id) as Row | undefined;
	return row && toCandidate(row);
}

export function listCandidates(db: DatabaseSync, filter: { q?: string; track?: string; status?: string } = {}): Candidate[] {
	const where: string[] = [];
	const args: string[] = [];
	const q = filter.q?.trim().toLowerCase();
	if (q) {
		where.push('(instr(lower(full_name), ?) > 0 OR instr(lower(email), ?) > 0)');
		args.push(q, q);
	}
	if (filter.track) {
		where.push('track = ?');
		args.push(filter.track);
	}
	if (filter.status) {
		where.push('status = ?');
		args.push(filter.status);
	}
	const sql = `SELECT * FROM candidates ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY lower(full_name), created_at`;
	return (db.prepare(sql).all(...args) as unknown as Row[]).map(toCandidate);
}

/** The standards pack decision currently applying to a candidate. */
export function currentStandards(db: DatabaseSync, candidateId: string): StandardsDecision | undefined {
	const row = db
		.prepare('SELECT * FROM candidate_standards WHERE candidate_id = ? ORDER BY id DESC LIMIT 1')
		.get(candidateId) as
		| { pack_id: string; pack_version: string; pack_sha256: string; decided_at: string; decided_by: string; reason: string }
		| undefined;
	return (
		row && {
			packId: row.pack_id,
			packVersion: row.pack_version,
			packSha256: row.pack_sha256,
			decidedAt: row.decided_at,
			decidedBy: row.decided_by,
			reason: row.reason
		}
	);
}

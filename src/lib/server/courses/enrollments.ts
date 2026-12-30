import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getPerson } from '../people/people.ts';
import { isTrack, type LoadedPack, type Track } from '../standards/pack.ts';

export const ENROLLMENT_STATUSES = {
	preparing: 'Preparing',
	in_training: 'In training',
	completed: 'Completed',
	withdrawn: 'Withdrawn'
} as const;
export type EnrollmentStatus = keyof typeof ENROLLMENT_STATUSES;
export const isEnrollmentStatus = (v: string): v is EnrollmentStatus => Object.hasOwn(ENROLLMENT_STATUSES, v);
const OPEN: EnrollmentStatus[] = ['preparing', 'in_training'];

/** A problem with the input the user can fix; its message is safe to show. */
export class EnrollmentError extends Error {}

/** One course a person takes. Name, email and member number are read from the person, never copied. */
export interface Enrollment {
	id: string;
	personId: string;
	fullName: string;
	email: string;
	memberNumber: string;
	track: Track;
	status: EnrollmentStatus;
	createdAt: string;
	updatedAt: string;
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
	person_id: string;
	full_name: string;
	email: string;
	member_number: string;
	track: Track;
	status: EnrollmentStatus;
	created_at: string;
	updated_at: string;
}

const SELECT = `SELECT e.id, e.person_id, p.full_name, p.email, p.member_number, e.track, e.status, e.created_at, e.updated_at
	FROM enrollments e JOIN people p ON p.id = e.person_id`;

const toEnrollment = (r: Row): Enrollment => ({
	id: r.id,
	personId: r.person_id,
	fullName: r.full_name,
	email: r.email,
	memberNumber: r.member_number,
	track: r.track,
	status: r.status,
	createdAt: r.created_at,
	updatedAt: r.updated_at
});

/** Enrolls a person in a course and records which standards pack applies, in one transaction. */
export function createEnrollment(db: DatabaseSync, pack: LoadedPack, personId: string, track: string, user: string, now: Date): Enrollment {
	if (!getPerson(db, personId)) throw new EnrollmentError('Person not found.');
	if (!isTrack(track)) throw new EnrollmentError('Choose the DMC, IDC or incoming IEC course.');
	const open = listEnrollments(db, { personId }).some((e) => e.track === track && OPEN.includes(e.status));
	if (open) throw new EnrollmentError('This person is already enrolled in that course. Complete or withdraw it first.');
	const id = randomUUID();
	const at = now.toISOString();
	db.exec('BEGIN');
	try {
		db.prepare('INSERT INTO enrollments (id, person_id, track, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(id, personId, track, at, at);
		db.prepare(
			`INSERT INTO enrollment_standards (enrollment_id, pack_id, pack_version, pack_sha256, decided_at, decided_by, reason)
			 VALUES (?, ?, ?, ?, ?, ?, ?)`
		).run(id, pack.id, pack.version, pack.sha256, at, user, 'Assigned at enrollment');
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
	return getEnrollment(db, id)!;
}

export function setEnrollmentStatus(db: DatabaseSync, id: string, status: string, now: Date): void {
	if (!getEnrollment(db, id)) throw new EnrollmentError('Course not found.');
	if (!isEnrollmentStatus(status)) throw new EnrollmentError('Choose a valid status.');
	db.prepare('UPDATE enrollments SET status = ?, updated_at = ? WHERE id = ?').run(status, now.toISOString(), id);
}

export function getEnrollment(db: DatabaseSync, id: string): Enrollment | undefined {
	const row = db.prepare(`${SELECT} WHERE e.id = ?`).get(id) as Row | undefined;
	return row && toEnrollment(row);
}

export function listEnrollments(db: DatabaseSync, filter: { q?: string; track?: string; status?: string; personId?: string } = {}): Enrollment[] {
	const where: string[] = [];
	const args: string[] = [];
	const q = filter.q?.trim().toLowerCase();
	if (q) {
		where.push('(instr(lower(p.full_name), ?) > 0 OR instr(lower(p.email), ?) > 0)');
		args.push(q, q);
	}
	if (filter.track) {
		where.push('e.track = ?');
		args.push(filter.track);
	}
	if (filter.status) {
		where.push('e.status = ?');
		args.push(filter.status);
	}
	if (filter.personId) {
		where.push('e.person_id = ?');
		args.push(filter.personId);
	}
	const order = filter.personId ? 'e.created_at, e.rowid' : 'lower(p.full_name), e.created_at';
	const sql = `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order}`;
	return (db.prepare(sql).all(...args) as unknown as Row[]).map(toEnrollment);
}

/** The standards pack decision currently applying to an enrollment. */
export function currentStandards(db: DatabaseSync, enrollmentId: string): StandardsDecision | undefined {
	const row = db
		.prepare('SELECT * FROM enrollment_standards WHERE enrollment_id = ? ORDER BY id DESC LIMIT 1')
		.get(enrollmentId) as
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

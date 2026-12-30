import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { migrate } from './migrate.ts';
import { migrations } from './migrations.ts';

const at = '2026-12-01T00:00:00.000Z';

/** A schema-5 database holding one candidate with a document, a verification and a submission. */
function version5() {
	const db = new DatabaseSync(':memory:');
	db.exec('PRAGMA foreign_keys = ON');
	migrate(db, migrations.filter((m) => m.id <= 5));
	db.prepare(
		`INSERT INTO candidates (id, full_name, email, phone, member_number, track, status, notes, created_at, updated_at)
		 VALUES ('c1', 'Alex Diver', 'a@example.com', '555', 'SDI 1', 'dmc', 'completed', 'Mornings', ?, ?)`
	).run(at, at);
	db.prepare(
		`INSERT INTO candidate_standards (candidate_id, pack_id, pack_version, pack_sha256, decided_at, decided_by, reason)
		 VALUES ('c1', 'p', '1', 'x', ?, 't', 'r')`
	).run(at);
	db.prepare(
		`INSERT INTO documents (id, storage_id, doc_type, original_name, media_type, size_bytes, sha256, uploaded_at, uploaded_by, candidate_id)
		 VALUES ('d1', 's1', 'other', 'a.png', 'image/png', 1, 'h', ?, 't', 'c1')`
	).run(at);
	db.prepare(
		`INSERT INTO verifications (id, candidate_id, requirement_id, pack_id, pack_version, state, recorded_at, recorded_by)
		 VALUES ('v1', 'c1', 'dmc.age', 'p', '1', 'verified', ?, 't')`
	).run(at);
	db.exec(`INSERT INTO verification_evidence VALUES ('v1', 'd1')`);
	db.prepare(
		`INSERT INTO submissions (id, candidate_id, form_name, submitted_on, submitted_by, recorded_at, recorded_by)
		 VALUES ('s1', 'c1', 'Form', '2026-12-01', 'Pat', ?, 't')`
	).run(at);
	return db;
}

describe('migration 6: one person, many courses', () => {
	it('splits each candidate into a person and one enrollment, keeping every id and link', () => {
		const db = version5();
		migrate(db, migrations);
		expect(db.prepare('SELECT id, full_name, email, phone, member_number, notes FROM people').all()).toEqual([
			{ id: 'c1', full_name: 'Alex Diver', email: 'a@example.com', phone: '555', member_number: 'SDI 1', notes: 'Mornings' }
		]);
		expect(db.prepare('SELECT id, person_id, track, status FROM enrollments').all()).toEqual([
			{ id: 'c1', person_id: 'c1', track: 'dmc', status: 'completed' }
		]);
		expect(db.prepare('SELECT person_id FROM documents').get()).toEqual({ person_id: 'c1' });
		expect(db.prepare('SELECT enrollment_id FROM verifications').get()).toEqual({ enrollment_id: 'c1' });
		expect(db.prepare('SELECT enrollment_id FROM enrollment_standards').get()).toEqual({ enrollment_id: 'c1' });
		expect(db.prepare('SELECT enrollment_id FROM submissions').get()).toEqual({ enrollment_id: 'c1' });
		expect(db.prepare('SELECT document_id FROM verification_evidence').get()).toEqual({ document_id: 'd1' });
		expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
	});

	it('leaves no reference to the old candidates table', () => {
		const db = version5();
		migrate(db, migrations);
		const schema = (db.prepare("SELECT group_concat(sql, ' ') AS s FROM sqlite_master WHERE sql IS NOT NULL").get() as { s: string }).s;
		expect(schema).not.toMatch(/candidate/i);
		expect(schema).toMatch(/REFERENCES "?enrollments"?/);
		expect(schema).toMatch(/REFERENCES "?people"?/);
	});

	it('enforces the new references', () => {
		const db = version5();
		migrate(db, migrations);
		expect(() =>
			db.prepare(`INSERT INTO enrollments (id, person_id, track, created_at, updated_at) VALUES ('e2', 'nobody', 'idc', ?, ?)`).run(at, at)
		).toThrow(/FOREIGN KEY/);
	});
});

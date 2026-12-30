import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { evidenceFor } from '../courses/verifications.ts';
import { getDocument, renameDocument, renamesOf } from '../documents/store.ts';
import { migrate, schemaVersion } from './migrate.ts';
import { migrations } from './migrations.ts';

const at = '2026-12-01T00:00:00.000Z';

it('migration 10 gives existing documents a nullable name and changes nothing else', () => {
	const db = new DatabaseSync(':memory:');
	db.exec('PRAGMA foreign_keys = ON');
	migrate(db, migrations.filter((m) => m.id <= 9));
	expect(schemaVersion(db)).toBe(9);
	db.exec(`INSERT INTO people (id, full_name, created_at, updated_at) VALUES ('p1', 'Alex Diver', '${at}', '${at}');
		INSERT INTO enrollments (id, person_id, track, created_at, updated_at) VALUES ('e1', 'p1', 'dmc', '${at}', '${at}');
		INSERT INTO verifications (id, enrollment_id, requirement_id, pack_id, pack_version, state, recorded_at, recorded_by) VALUES ('v1', 'e1', 'dmc.age', 'p', '1', 'verified', '${at}', 't');`);
	const add = db.prepare(
		`INSERT INTO documents (id, storage_id, doc_type, original_name, media_type, size_bytes, sha256, uploaded_at, uploaded_by, person_id)
		 VALUES (?, ?, 'credential', ?, 'image/jpeg', 1, ?, ?, 't', 'p1')`
	);
	add.run('d1', 's1', 'image.jpg', 'hash1', at);
	add.run('d2', 's2', 'card.jpg', 'hash2', '2026-12-02T00:00:00.000Z');
	db.exec(`INSERT INTO verification_evidence VALUES ('v1', 'd1'), ('v1', 'd2')`);
	const before = db.prepare('SELECT * FROM documents ORDER BY id').all();

	expect(migrate(db, migrations)).toEqual([10]);
	expect(schemaVersion(db)).toBe(10);
	expect(db.prepare('SELECT * FROM documents ORDER BY id').all()).toEqual(before.map((row) => ({ ...row, name: null })));
	expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
	expect(getDocument(db, 'd1')!.name).toMatch(/^Certification or credential, 2026-1/);
	expect(getDocument(db, 'd2')!.name).toBe('card.jpg');

	renameDocument(db, 'd1', 'Card front', 't', new Date(at));
	expect(getDocument(db, 'd1')).toMatchObject({ name: 'Card front', originalName: 'image.jpg', sha256: 'hash1' });
	expect(evidenceFor(db, 'v1')).toEqual([{ id: 'd1', name: 'Card front' }, { id: 'd2', name: 'card.jpg' }]);
	expect(renamesOf(db, 'd1')).toHaveLength(1);
});

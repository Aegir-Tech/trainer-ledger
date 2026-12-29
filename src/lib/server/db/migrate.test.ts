import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { migrate, schemaVersion, type Migration } from './migrate.ts';

const create = (id: number, sql: string): Migration => ({ id, name: `m${id}`, sql });

describe('migrate', () => {
	it('applies pending migrations in id order and records them', () => {
		const db = new DatabaseSync(':memory:');
		const applied = migrate(db, [create(2, 'ALTER TABLE t ADD COLUMN b TEXT'), create(1, 'CREATE TABLE t (a TEXT)')]);
		expect(applied).toEqual([1, 2]);
		expect(schemaVersion(db)).toBe(2);
		db.prepare('INSERT INTO t (a, b) VALUES (?, ?)').run('x', 'y');
	});

	it('is idempotent', () => {
		const db = new DatabaseSync(':memory:');
		const list = [create(1, 'CREATE TABLE t (a TEXT)')];
		migrate(db, list);
		expect(migrate(db, list)).toEqual([]);
		expect(schemaVersion(db)).toBe(1);
	});

	it('rolls back a failing migration and keeps earlier ones', () => {
		const db = new DatabaseSync(':memory:');
		expect(() =>
			migrate(db, [create(1, 'CREATE TABLE t (a TEXT)'), create(2, 'CREATE TABLE u (a TEXT); SELECT * FROM missing')])
		).toThrow(/migration 2/);
		expect(schemaVersion(db)).toBe(1);
		const u = db.prepare("SELECT name FROM sqlite_master WHERE name = 'u'").get();
		expect(u).toBeUndefined();
	});

	it('refuses an applied migration whose SQL has changed', () => {
		const db = new DatabaseSync(':memory:');
		migrate(db, [create(1, 'CREATE TABLE t (a TEXT)')]);
		expect(() => migrate(db, [create(1, 'CREATE TABLE t (a INTEGER)')])).toThrow(/changed/);
	});

	it('refuses duplicate migration ids', () => {
		const db = new DatabaseSync(':memory:');
		expect(() => migrate(db, [create(1, 'SELECT 1'), create(1, 'SELECT 2')])).toThrow(/duplicate/);
	});

	it('reports version 0 for an empty database', () => {
		expect(schemaVersion(new DatabaseSync(':memory:'))).toBe(0);
	});
});

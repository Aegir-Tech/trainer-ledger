import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export interface Migration {
	id: number;
	name: string;
	sql: string;
	/**
	 * Run with foreign keys off, for rebuilding a referenced table (SQLite's documented 12-step procedure).
	 * References are checked before commit; any violation rolls the migration back.
	 */
	foreignKeysOff?: boolean;
}

const checksum = (sql: string) => createHash('sha256').update(sql).digest('hex');

function ensureTable(db: DatabaseSync) {
	db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		id INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		checksum TEXT NOT NULL,
		applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	)`);
}

export function schemaVersion(db: DatabaseSync): number {
	ensureTable(db);
	const row = db.prepare('SELECT COALESCE(MAX(id), 0) AS version FROM schema_migrations').get() as { version: number };
	return row.version;
}

/** Applies pending migrations in id order, each in its own transaction. Returns the ids applied. */
export function migrate(db: DatabaseSync, migrations: readonly Migration[]): number[] {
	const ordered = [...migrations].sort((a, b) => a.id - b.id);
	ordered.forEach((m, i) => {
		if (i > 0 && ordered[i - 1].id === m.id) throw new Error(`duplicate migration id ${m.id}`);
	});

	ensureTable(db);
	const applied = new Map(
		(db.prepare('SELECT id, checksum FROM schema_migrations').all() as { id: number; checksum: string }[]).map((r) => [
			r.id,
			r.checksum
		])
	);
	const record = db.prepare('INSERT INTO schema_migrations (id, name, checksum) VALUES (?, ?, ?)');
	const done: number[] = [];

	for (const m of ordered) {
		const sum = checksum(m.sql);
		const existing = applied.get(m.id);
		if (existing !== undefined) {
			if (existing !== sum) throw new Error(`migration ${m.id} (${m.name}) changed after it was applied`);
			continue;
		}
		const keysWereOn = (db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys === 1;
		if (m.foreignKeysOff) db.exec('PRAGMA foreign_keys = OFF');
		db.exec('BEGIN');
		try {
			db.exec(m.sql);
			if (m.foreignKeysOff) {
				const broken = db.prepare('PRAGMA foreign_key_check').all();
				if (broken.length) throw new Error(`foreign key check found ${broken.length} broken reference(s)`);
			}
			record.run(m.id, m.name, sum);
			db.exec('COMMIT');
		} catch (err) {
			db.exec('ROLLBACK');
			throw new Error(`migration ${m.id} (${m.name}) failed: ${(err as Error).message}`, { cause: err });
		} finally {
			if (m.foreignKeysOff && keysWereOn) db.exec('PRAGMA foreign_keys = ON');
		}
		done.push(m.id);
	}
	return done;
}

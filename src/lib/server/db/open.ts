import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './migrate.ts';
import { migrations } from './migrations.ts';

export const DATABASE_FILE = 'trainer-ledger.sqlite';

/** Opens (creating if needed) the app database in dataDir and brings its schema up to date. */
export function openDatabase(dataDir: string): DatabaseSync {
	mkdirSync(dataDir, { recursive: true, mode: 0o700 });
	const db = new DatabaseSync(path.join(dataDir, DATABASE_FILE));
	db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
	migrate(db, migrations);
	return db;
}

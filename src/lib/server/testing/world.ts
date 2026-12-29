import { readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from '../db/migrate.ts';
import { migrations } from '../db/migrations.ts';
import { validatePack, type LoadedPack } from '../standards/pack.ts';

const PACK_FILE = path.join(process.cwd(), 'content', 'standards', 'sdi-part4-0127.json');

/** A migrated in-memory database and the bundled standards pack. */
export function world(): { db: DatabaseSync; pack: LoadedPack } {
	const db = new DatabaseSync(':memory:');
	db.exec('PRAGMA foreign_keys = ON');
	migrate(db, migrations);
	const text = readFileSync(PACK_FILE);
	const pack = { ...validatePack(JSON.parse(text.toString('utf8'))), sha256: 'test-sha', file: 'sdi-part4-0127.json' };
	return { db, pack };
}

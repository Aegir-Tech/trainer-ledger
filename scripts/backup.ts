// Writes a verified backup of the data folder. Safe while the app is running, on the same machine.
// Usage: node scripts/backup.ts
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createBackup } from '../src/lib/server/backup/backup.ts';
import { resolveBackupDir, resolveCustomContentDir, resolveDataDir } from '../src/lib/server/config.ts';
import { DATABASE_FILE } from '../src/lib/server/db/open.ts';

const cwd = process.cwd();
const dataDir = resolveDataDir(process.env, cwd);
const file = path.join(dataDir, DATABASE_FILE);

try {
	// A wrong folder must fail here, not produce a backup of a new, empty database.
	if (!existsSync(file)) throw new Error(`there is no database at ${file}. Check TRAINER_LEDGER_DATA_DIR.`);
	const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string };
	// Opened directly and read-only: a backup never migrates or changes a database the app is using.
	const db = new DatabaseSync(file, { readOnly: true, timeout: 5000 });
	try {
		const backupRoot = resolveBackupDir(process.env, dataDir, cwd);
		const summary = createBackup({ db, dataDir, backupRoot, customDir: resolveCustomContentDir(process.env, cwd), now: new Date(), appVersion: version });
		console.log(`Backup created and verified: ${path.join(backupRoot, summary.name)} (${summary.documents} documents, ${summary.customFiles} custom files).`);
		for (const s of summary.skipped) console.error(`Not included from custom content: ${s}`);
	} finally {
		db.close();
	}
} catch (err) {
	console.error(`Backup failed: ${(err as Error).message}`);
	process.exit(1);
}

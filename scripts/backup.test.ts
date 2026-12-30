import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verifyBackup } from '../src/lib/server/backup/backup.ts';
import { DATABASE_FILE, openDatabase } from '../src/lib/server/db/open.ts';
import { tempDir } from '../src/lib/server/testing/fixtures.ts';

const script = path.join(import.meta.dirname, 'backup.ts');
let temp: ReturnType<typeof tempDir>;
let dataDir: string;
let backups: string;
let custom: string;

beforeEach(() => {
	temp = tempDir();
	dataDir = path.join(temp.dir, 'data');
	backups = path.join(temp.dir, 'backups');
	custom = path.join(temp.dir, 'custom');
});
afterEach(() => temp.cleanup());

const run = () =>
	spawnSync(process.execPath, [script], {
		encoding: 'utf8',
		cwd: temp.dir,
		env: { ...process.env, TRAINER_LEDGER_DATA_DIR: dataDir, TRAINER_LEDGER_BACKUP_DIR: backups, TRAINER_LEDGER_CUSTOM_CONTENT_DIR: custom }
	});

describe('backup script', () => {
	it('backs up what the running app has written, and names what it left out', () => {
		mkdirSync(path.join(custom, 'overrides'), { recursive: true });
		writeFileSync(path.join(custom, 'overrides', 'bad name.json'), '{}');
		const db = openDatabase(dataDir);
		try {
			db.exec("CREATE TABLE probe (x TEXT); INSERT INTO probe VALUES ('still in the write-ahead log')");
			const result = run();
			expect(result.stderr).toContain('bad name.json');
			expect(result.status).toBe(0);
		} finally {
			db.close();
		}
		const [name, ...others] = readdirSync(backups);
		expect(others).toEqual([]);
		expect(verifyBackup(path.join(backups, name))).toEqual({ ok: true, problems: [] });
		const copy = new DatabaseSync(path.join(backups, name, DATABASE_FILE), { readOnly: true });
		expect(copy.prepare('SELECT x FROM probe').get()).toEqual({ x: 'still in the write-ahead log' });
		copy.close();
	});

	it('works while the app is stopped', () => {
		openDatabase(dataDir).close();
		expect(run().status).toBe(0);
		expect(readdirSync(backups)).toHaveLength(1);
	});

	it('fails without creating anything when there is no database', () => {
		const result = run();
		expect(result.status).toBe(1);
		expect(result.stderr).toContain('TRAINER_LEDGER_DATA_DIR');
		expect(existsSync(dataDir)).toBe(false);
		expect(existsSync(backups)).toBe(false);
	});

	it('never migrates the database it reads', () => {
		mkdirSync(dataDir);
		const db = new DatabaseSync(path.join(dataDir, DATABASE_FILE));
		db.exec('CREATE TABLE old (x)');
		db.close();
		expect(run().status).toBe(1);
		const after = new DatabaseSync(path.join(dataDir, DATABASE_FILE), { readOnly: true });
		expect(after.prepare('SELECT name FROM sqlite_schema').all()).toEqual([{ name: 'old' }]);
		after.close();
		expect(readdirSync(backups)).toEqual([]);
	});
});

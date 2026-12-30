import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createBackup } from '../src/lib/server/backup/backup.ts';
import { openDatabase } from '../src/lib/server/db/open.ts';
import { tempDir } from '../src/lib/server/testing/fixtures.ts';

const script = path.join(import.meta.dirname, 'restore.ts');
const run = (...args: string[]) => {
	try {
		return { code: 0, out: execFileSync(process.execPath, [script, ...args], { encoding: 'utf8', stdio: 'pipe' }) };
	} catch (err) {
		const e = err as { status: number; stderr: string };
		return { code: e.status, out: e.stderr };
	}
};

describe('restore script', () => {
	it('restores a backup into a new data folder with plain node', () => {
		const { dir, cleanup } = tempDir();
		try {
			const dataDir = path.join(dir, 'data');
			const db = openDatabase(dataDir);
			const { name } = createBackup({ db, customDir: path.join(dir, 'custom'), dataDir, backupRoot: path.join(dir, 'b'), now: new Date(), appVersion: 'test' });
			db.close();
			const target = path.join(dir, 'restored');
			const result = run(path.join(dir, 'b', name), target);
			expect(result.code).toBe(0);
			expect(result.out).toContain('TRAINER_LEDGER_DATA_DIR');
			expect(existsSync(path.join(target, 'trainer-ledger.sqlite'))).toBe(true);
		} finally {
			cleanup();
		}
	});

	it('prints usage and fails without arguments', () => {
		const result = run();
		expect(result.code).toBe(2);
		expect(result.out).toContain('Usage');
	});

	it('reports a failed restore', () => {
		const { dir, cleanup } = tempDir();
		try {
			const result = run(path.join(dir, 'missing'), path.join(dir, 'target'));
			expect(result.code).toBe(1);
			expect(result.out).toContain('manifest.json');
		} finally {
			cleanup();
		}
	});
});

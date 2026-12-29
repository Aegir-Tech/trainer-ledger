import { mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from './open.ts';
import { schemaVersion } from './migrate.ts';
import { migrations } from './migrations.ts';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('openDatabase', () => {
	it('creates the data dir and database, and applies all migrations', () => {
		const dir = path.join(mkdtempSync(path.join(tmpdir(), 'tl-')), 'nested');
		dirs.push(path.dirname(dir));
		const db = openDatabase(dir);
		expect(existsSync(path.join(dir, 'trainer-ledger.sqlite'))).toBe(true);
		expect(schemaVersion(db)).toBe(Math.max(...migrations.map((m) => m.id)));
		expect(db.prepare('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
		expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
		db.close();
	});

	it('keeps data across reopen', () => {
		const dir = mkdtempSync(path.join(tmpdir(), 'tl-'));
		dirs.push(dir);
		const first = openDatabase(dir);
		first.prepare("INSERT INTO app_settings (key, value) VALUES ('k', 'v')").run();
		first.close();
		const second = openDatabase(dir);
		expect(second.prepare("SELECT value FROM app_settings WHERE key = 'k'").get()).toEqual({ value: 'v' });
		second.close();
	});
});

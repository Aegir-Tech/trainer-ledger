import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../db/migrate.ts';
import { migrations } from '../db/migrations.ts';
import { ABSOLUTE_MS, IDLE_MS, createSession, deleteSession, validateSession } from './sessions.ts';

let db: DatabaseSync;
const t0 = Date.UTC(2026, 11, 29, 12);
beforeEach(() => {
	db = new DatabaseSync(':memory:');
	migrate(db, migrations);
});

describe('sessions', () => {
	it('issues a random token that validates', () => {
		const a = createSession(db, t0);
		const b = createSession(db, t0);
		expect(a).not.toBe(b);
		expect(a.length).toBeGreaterThanOrEqual(43);
		expect(validateSession(db, a, t0 + 1000)).toBe(true);
	});

	it('stores only a hash of the token', () => {
		const token = createSession(db, t0);
		const rows = db.prepare('SELECT * FROM sessions').all();
		expect(JSON.stringify(rows)).not.toContain(token);
	});

	it('rejects unknown and empty tokens', () => {
		expect(validateSession(db, 'nope', t0)).toBe(false);
		expect(validateSession(db, '', t0)).toBe(false);
	});

	it('expires after the idle limit and removes the row', () => {
		const token = createSession(db, t0);
		expect(validateSession(db, token, t0 + IDLE_MS + 1)).toBe(false);
		expect(db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 0 });
	});

	it('slides the idle limit on use but not past the absolute limit', () => {
		const token = createSession(db, t0);
		let now = t0;
		while (now + IDLE_MS / 2 < t0 + ABSOLUTE_MS) {
			now += IDLE_MS / 2;
			expect(validateSession(db, token, now)).toBe(true);
		}
		expect(validateSession(db, token, t0 + ABSOLUTE_MS + 1)).toBe(false);
	});

	it('deletes a session on sign-out', () => {
		const token = createSession(db, t0);
		deleteSession(db, token);
		expect(validateSession(db, token, t0)).toBe(false);
	});
});

import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const SESSION_COOKIE = 'tl_session';
export const IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export function createSession(db: DatabaseSync, now: number): string {
	const token = randomBytes(32).toString('base64url');
	db.prepare('INSERT INTO sessions (token_hash, created_ms, last_seen_ms) VALUES (?, ?, ?)').run(digest(token), now, now);
	return token;
}

/** True when the token is a live session; refreshes its idle timer and drops it once expired. */
export function validateSession(db: DatabaseSync, token: string, now: number): boolean {
	if (!token) return false;
	const hash = digest(token);
	const row = db.prepare('SELECT created_ms, last_seen_ms FROM sessions WHERE token_hash = ?').get(hash) as
		| { created_ms: number; last_seen_ms: number }
		| undefined;
	if (!row) return false;
	if (now - row.last_seen_ms > IDLE_MS || now - row.created_ms > ABSOLUTE_MS) {
		db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
		return false;
	}
	db.prepare('UPDATE sessions SET last_seen_ms = ? WHERE token_hash = ?').run(now, hash);
	return true;
}

export function deleteSession(db: DatabaseSync, token: string): void {
	db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(token));
}

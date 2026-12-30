import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

export const SESSION_COOKIE = 'tl_session';
export const IDLE_MS = 7 * 24 * 60 * 60 * 1000;
export const ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

/** `identity` says how the session was opened (see `sessionIdentity`); it is valid only while that still applies. */
export function createSession(db: DatabaseSync, now: number, identity = 'password'): string {
	const token = randomBytes(32).toString('base64url');
	db.prepare('INSERT INTO sessions (token_hash, created_ms, last_seen_ms, identity) VALUES (?, ?, ?, ?)').run(digest(token), now, now, identity);
	return token;
}

/** True when the token is a live session; refreshes its idle timer and drops it once expired. */
export function validateSession(db: DatabaseSync, token: string, now: number, identity = 'password'): boolean {
	if (!token) return false;
	const hash = digest(token);
	const row = db.prepare('SELECT created_ms, last_seen_ms, identity FROM sessions WHERE token_hash = ?').get(hash) as
		| { created_ms: number; last_seen_ms: number; identity: string }
		| undefined;
	if (!row) return false;
	if (row.identity !== identity || now - row.last_seen_ms > IDLE_MS || now - row.created_ms > ABSOLUTE_MS) {
		db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
		return false;
	}
	db.prepare('UPDATE sessions SET last_seen_ms = ? WHERE token_hash = ?').run(now, hash);
	return true;
}

export function deleteSession(db: DatabaseSync, token: string): void {
	db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(digest(token));
}

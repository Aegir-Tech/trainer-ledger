import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { hash } from './content.ts';

/** Long enough for a full day's session, so a forgotten link does not stay open. */
export const DISPLAY_HOURS = 12;

/** Creates a read-only link for one audience display. Only its hash is stored, so it cannot be shown again. */
export function createDisplay(db: DatabaseSync, sessionId: string, now: Date): string {
	const token = randomBytes(32).toString('base64url');
	const expires = new Date(now.getTime() + DISPLAY_HOURS * 3_600_000);
	db.prepare('INSERT INTO presentation_displays (token_hash, session_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
		hash(token),
		sessionId,
		now.toISOString(),
		expires.toISOString()
	);
	return token;
}

/** The open session a link belongs to; undefined for unknown, expired and revoked links alike. */
export function displaySession(db: DatabaseSync, token: string, now: Date): string | undefined {
	const row = db
		.prepare(
			`SELECT d.session_id AS id FROM presentation_displays d JOIN presentation_sessions s ON s.id = d.session_id
			 WHERE d.token_hash = ? AND d.revoked_at IS NULL AND d.expires_at > ? AND s.ended_at IS NULL`
		)
		.get(hash(token), now.toISOString()) as { id: string } | undefined;
	return row?.id;
}

export function activeDisplays(db: DatabaseSync, sessionId: string, now: Date): number {
	return (
		db.prepare('SELECT COUNT(*) AS n FROM presentation_displays WHERE session_id = ? AND revoked_at IS NULL AND expires_at > ?').get(sessionId, now.toISOString()) as {
			n: number;
		}
	).n;
}

export function revokeDisplays(db: DatabaseSync, sessionId: string, now: Date): void {
	db.prepare('UPDATE presentation_displays SET revoked_at = ? WHERE session_id = ? AND revoked_at IS NULL').run(now.toISOString(), sessionId);
}

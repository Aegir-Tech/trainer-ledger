import type { DatabaseSync } from 'node:sqlite';
import { hashPassword, passwordProblem, verifyPassword } from './password.ts';

// Compared against when the username is wrong, so both failures take the same time.
const DUMMY_HASH = hashPassword('dummy password for timing');

export function hasOwner(db: DatabaseSync): boolean {
	return db.prepare('SELECT 1 FROM owner WHERE id = 1').get() !== undefined;
}

export async function createOwner(db: DatabaseSync, username: string, password: string): Promise<void> {
	const name = username.trim();
	if (!name || name.length > 64) throw new Error('Enter a username of 1 to 64 characters.');
	const problem = passwordProblem(password);
	if (problem) throw new Error(problem);
	const hash = await hashPassword(password);
	const result = db.prepare('INSERT OR IGNORE INTO owner (id, username, password_hash) VALUES (1, ?, ?)').run(name, hash);
	if (result.changes === 0) throw new Error('An owner account already exists.');
}

export async function authenticate(db: DatabaseSync, username: string, password: string): Promise<boolean> {
	const row = db.prepare('SELECT username, password_hash FROM owner WHERE id = 1').get() as
		| { username: string; password_hash: string }
		| undefined;
	const matches = row !== undefined && row.username.toLowerCase() === username.trim().toLowerCase();
	const ok = await verifyPassword(password, matches ? row.password_hash : await DUMMY_HASH);
	return matches && ok;
}

export function ownerName(db: DatabaseSync): string | null {
	const row = db.prepare('SELECT username FROM owner WHERE id = 1').get() as { username: string } | undefined;
	return row?.username ?? null;
}

import type { DatabaseSync } from 'node:sqlite';

export interface Settings {
	trainerName: string;
	trainerMember: string;
	/** Days before an expiry date to start warning. A local choice, not an agency rule. */
	warnDays: number;
}

const DEFAULTS: Settings = { trainerName: '', trainerMember: '', warnDays: 30 };

export function getSettings(db: DatabaseSync): Settings {
	const rows = db.prepare("SELECT key, value FROM app_settings WHERE key IN ('trainer_name', 'trainer_member', 'warn_days')").all() as {
		key: string;
		value: string;
	}[];
	const map = new Map(rows.map((r) => [r.key, r.value]));
	return {
		trainerName: map.get('trainer_name') ?? DEFAULTS.trainerName,
		trainerMember: map.get('trainer_member') ?? DEFAULTS.trainerMember,
		warnDays: map.has('warn_days') ? Number(map.get('warn_days')) : DEFAULTS.warnDays
	};
}

export function saveSettings(db: DatabaseSync, s: Settings): void {
	if (!Number.isInteger(s.warnDays)) throw new Error('Use a whole number of days.');
	if (s.warnDays < 0 || s.warnDays > 365) throw new Error('Use a lead time between 0 and 365 days.');
	if (s.trainerName.length > 120 || s.trainerMember.length > 40) throw new Error('Name or member number is too long.');
	const put = db.prepare(
		"INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
	);
	db.exec('BEGIN');
	try {
		put.run('trainer_name', s.trainerName.trim());
		put.run('trainer_member', s.trainerMember.trim());
		put.run('warn_days', String(s.warnDays));
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
}

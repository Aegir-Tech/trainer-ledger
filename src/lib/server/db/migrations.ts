import type { Migration } from './migrate';

/** Ordered schema migrations. Never edit an applied migration; add a new one. */
export const migrations: readonly Migration[] = [
	{
		id: 1,
		name: 'app_settings',
		sql: `CREATE TABLE app_settings (
			key TEXT PRIMARY KEY,
			value TEXT NOT NULL,
			updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
		) STRICT;`
	}
];

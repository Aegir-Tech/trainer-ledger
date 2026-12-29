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
	},
	{
		id: 2,
		name: 'owner_and_sessions',
		sql: `CREATE TABLE owner (
			id INTEGER PRIMARY KEY CHECK (id = 1),
			username TEXT NOT NULL,
			password_hash TEXT NOT NULL,
			created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
		) STRICT;
		CREATE TABLE sessions (
			token_hash TEXT PRIMARY KEY,
			created_ms INTEGER NOT NULL,
			last_seen_ms INTEGER NOT NULL
		) STRICT;`
	}
];

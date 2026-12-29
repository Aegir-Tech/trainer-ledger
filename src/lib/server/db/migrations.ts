import type { Migration } from './migrate.ts';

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
	},
	{
		id: 3,
		name: 'documents',
		sql: `CREATE TABLE documents (
			id TEXT PRIMARY KEY,
			storage_id TEXT NOT NULL UNIQUE,
			doc_type TEXT NOT NULL,
			original_name TEXT NOT NULL,
			media_type TEXT NOT NULL,
			size_bytes INTEGER NOT NULL,
			sha256 TEXT NOT NULL,
			note TEXT NOT NULL DEFAULT '',
			uploaded_at TEXT NOT NULL,
			uploaded_by TEXT NOT NULL,
			status TEXT NOT NULL DEFAULT 'unverified'
				CHECK (status IN ('unverified', 'in_progress', 'verified', 'requires_correction', 'expired', 'superseded')),
			replaces_id TEXT REFERENCES documents (id)
		) STRICT;
		CREATE INDEX documents_uploaded_at ON documents (uploaded_at);`
	}
];

export const latestSchemaVersion = Math.max(...migrations.map((m) => m.id));

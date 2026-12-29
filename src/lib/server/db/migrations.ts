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
	},
	{
		id: 4,
		name: 'candidates_and_verifications',
		sql: `CREATE TABLE candidates (
			id TEXT PRIMARY KEY,
			full_name TEXT NOT NULL,
			email TEXT NOT NULL DEFAULT '',
			phone TEXT NOT NULL DEFAULT '',
			member_number TEXT NOT NULL DEFAULT '',
			track TEXT NOT NULL CHECK (track IN ('dmc', 'idc')),
			status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'in_training', 'completed', 'withdrawn')),
			notes TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		) STRICT;
		CREATE TABLE candidate_standards (
			id INTEGER PRIMARY KEY,
			candidate_id TEXT NOT NULL REFERENCES candidates (id),
			pack_id TEXT NOT NULL,
			pack_version TEXT NOT NULL,
			pack_sha256 TEXT NOT NULL,
			decided_at TEXT NOT NULL,
			decided_by TEXT NOT NULL,
			reason TEXT NOT NULL
		) STRICT;
		CREATE TABLE verifications (
			id TEXT PRIMARY KEY,
			candidate_id TEXT NOT NULL REFERENCES candidates (id),
			requirement_id TEXT NOT NULL,
			pack_id TEXT NOT NULL,
			pack_version TEXT NOT NULL,
			state TEXT NOT NULL CHECK (state IN ('pending', 'received', 'verified', 'requires_correction', 'not_applicable')),
			value_number REAL,
			value_date TEXT,
			expires_on TEXT,
			verifier TEXT NOT NULL DEFAULT '',
			verifier_member TEXT NOT NULL DEFAULT '',
			method TEXT NOT NULL DEFAULT '' CHECK (method IN ('', 'reviewed_original', 'paper_signoff', 'external_record')),
			verified_on TEXT,
			notes TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			recorded_at TEXT NOT NULL,
			recorded_by TEXT NOT NULL,
			supersedes_id TEXT REFERENCES verifications (id)
		) STRICT;
		CREATE INDEX verifications_candidate ON verifications (candidate_id, requirement_id, recorded_at);
		CREATE TABLE verification_evidence (
			verification_id TEXT NOT NULL REFERENCES verifications (id),
			document_id TEXT NOT NULL REFERENCES documents (id),
			PRIMARY KEY (verification_id, document_id)
		) STRICT;
		CREATE TABLE bring_list_messages (
			id TEXT PRIMARY KEY,
			candidate_id TEXT NOT NULL REFERENCES candidates (id),
			communicated_at TEXT NOT NULL,
			communicated_by TEXT NOT NULL,
			items_json TEXT NOT NULL
		) STRICT;
		ALTER TABLE documents ADD COLUMN candidate_id TEXT REFERENCES candidates (id);
		CREATE INDEX documents_candidate ON documents (candidate_id);`
	}
];

export const latestSchemaVersion = Math.max(...migrations.map((m) => m.id));

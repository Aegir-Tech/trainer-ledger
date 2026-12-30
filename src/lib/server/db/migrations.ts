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
	},
	{
		id: 5,
		name: 'incoming_iec',
		foreignKeysOff: true,
		sql: `CREATE TABLE candidates_new (
			id TEXT PRIMARY KEY,
			full_name TEXT NOT NULL,
			email TEXT NOT NULL DEFAULT '',
			phone TEXT NOT NULL DEFAULT '',
			member_number TEXT NOT NULL DEFAULT '',
			track TEXT NOT NULL CHECK (track IN ('dmc', 'idc', 'iec')),
			status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'in_training', 'completed', 'withdrawn')),
			notes TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		) STRICT;
		INSERT INTO candidates_new SELECT id, full_name, email, phone, member_number, track, status, notes, created_at, updated_at FROM candidates;
		DROP TABLE candidates;
		ALTER TABLE candidates_new RENAME TO candidates;
		ALTER TABLE verifications ADD COLUMN conducted_by TEXT NOT NULL DEFAULT '';
		ALTER TABLE verifications ADD COLUMN conducted_by_member TEXT NOT NULL DEFAULT '';
		CREATE TABLE iec_records (
			id TEXT PRIMARY KEY,
			candidate_id TEXT NOT NULL REFERENCES candidates (id),
			state TEXT NOT NULL CHECK (state IN ('scheduled', 'in_progress', 'additional_development', 'completed')),
			on_date TEXT NOT NULL,
			evaluator TEXT NOT NULL,
			evaluator_member TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			recorded_at TEXT NOT NULL,
			recorded_by TEXT NOT NULL
		) STRICT;
		CREATE INDEX iec_records_candidate ON iec_records (candidate_id, recorded_at);
		CREATE TABLE submissions (
			id TEXT PRIMARY KEY,
			candidate_id TEXT NOT NULL REFERENCES candidates (id),
			form_name TEXT NOT NULL,
			submitted_on TEXT NOT NULL,
			submitted_by TEXT NOT NULL,
			notes TEXT NOT NULL DEFAULT '',
			recorded_at TEXT NOT NULL,
			recorded_by TEXT NOT NULL,
			processed_on TEXT,
			processed_reference TEXT NOT NULL DEFAULT '',
			processed_by TEXT NOT NULL DEFAULT '',
			processed_recorded_at TEXT
		) STRICT;
		CREATE TABLE submission_documents (
			submission_id TEXT NOT NULL REFERENCES submissions (id),
			document_id TEXT NOT NULL REFERENCES documents (id),
			PRIMARY KEY (submission_id, document_id)
		) STRICT;`
	},
	{
		id: 6,
		name: 'people_and_enrollments',
		foreignKeysOff: true,
		// Each candidate becomes a person (contact details, documents) with one enrollment (a course). Ids are kept.
		sql: `CREATE TABLE people (
			id TEXT PRIMARY KEY,
			full_name TEXT NOT NULL,
			email TEXT NOT NULL DEFAULT '',
			phone TEXT NOT NULL DEFAULT '',
			member_number TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		) STRICT;
		INSERT INTO people SELECT id, full_name, email, phone, member_number, notes, created_at, updated_at FROM candidates;

		ALTER TABLE candidates RENAME TO enrollments;
		CREATE TABLE enrollments_new (
			id TEXT PRIMARY KEY,
			person_id TEXT NOT NULL REFERENCES people (id),
			track TEXT NOT NULL CHECK (track IN ('dmc', 'idc', 'iec')),
			status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing', 'in_training', 'completed', 'withdrawn')),
			created_at TEXT NOT NULL,
			updated_at TEXT NOT NULL
		) STRICT;
		INSERT INTO enrollments_new SELECT id, id, track, status, created_at, updated_at FROM enrollments;
		DROP TABLE enrollments;
		ALTER TABLE enrollments_new RENAME TO enrollments;
		CREATE INDEX enrollments_person ON enrollments (person_id);

		ALTER TABLE candidate_standards RENAME TO enrollment_standards;
		ALTER TABLE enrollment_standards RENAME COLUMN candidate_id TO enrollment_id;
		ALTER TABLE verifications RENAME COLUMN candidate_id TO enrollment_id;
		ALTER TABLE bring_list_messages RENAME COLUMN candidate_id TO enrollment_id;
		ALTER TABLE iec_records RENAME COLUMN candidate_id TO enrollment_id;
		ALTER TABLE submissions RENAME COLUMN candidate_id TO enrollment_id;
		DROP INDEX verifications_candidate;
		CREATE INDEX verifications_enrollment ON verifications (enrollment_id, requirement_id, recorded_at);
		DROP INDEX iec_records_candidate;
		CREATE INDEX iec_records_enrollment ON iec_records (enrollment_id, recorded_at);

		CREATE TABLE documents_new (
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
			replaces_id TEXT REFERENCES documents (id),
			person_id TEXT REFERENCES people (id)
		) STRICT;
		INSERT INTO documents_new SELECT id, storage_id, doc_type, original_name, media_type, size_bytes, sha256, note,
			uploaded_at, uploaded_by, status, replaces_id, candidate_id FROM documents;
		DROP TABLE documents;
		ALTER TABLE documents_new RENAME TO documents;
		CREATE INDEX documents_uploaded_at ON documents (uploaded_at);
		CREATE INDEX documents_person ON documents (person_id);`
	},
	{
		id: 7,
		name: 'presentations',
		// Sessions are pinned to a snapshot of the content they started with. Coverage is append-only: the newest
		// record per enrollment and slide applies. Display links are stored as hashes.
		sql: `CREATE TABLE content_versions (
			id INTEGER PRIMARY KEY,
			topic_id TEXT NOT NULL,
			version TEXT NOT NULL,
			sha256 TEXT NOT NULL,
			json TEXT NOT NULL,
			first_seen_at TEXT NOT NULL,
			UNIQUE (topic_id, version, sha256)
		) STRICT;
		CREATE TABLE content_overrides (
			file TEXT PRIMARY KEY,
			json TEXT NOT NULL,
			accepted_at TEXT NOT NULL
		) STRICT;
		CREATE TABLE content_acknowledgements (
			topic_id TEXT NOT NULL,
			path TEXT NOT NULL,
			default_sha256 TEXT NOT NULL,
			acknowledged_at TEXT NOT NULL,
			acknowledged_by TEXT NOT NULL,
			PRIMARY KEY (topic_id, path, default_sha256)
		) STRICT;
		CREATE TABLE presentation_snapshots (
			sha256 TEXT PRIMARY KEY,
			json TEXT NOT NULL,
			created_at TEXT NOT NULL
		) STRICT;
		CREATE TABLE presentation_sessions (
			id TEXT PRIMARY KEY,
			series TEXT NOT NULL CHECK (series IN ('s1', 's2', 'end')),
			track TEXT NOT NULL CHECK (track IN ('dmc', 'idc', 'iec')),
			snapshot_sha256 TEXT NOT NULL REFERENCES presentation_snapshots (sha256),
			presenter TEXT NOT NULL,
			presenter_member TEXT NOT NULL DEFAULT '',
			started_at TEXT NOT NULL,
			started_by TEXT NOT NULL,
			ended_at TEXT,
			presenter_slide TEXT NOT NULL,
			audience_slide TEXT NOT NULL,
			revealed INTEGER NOT NULL DEFAULT 0 CHECK (revealed IN (0, 1)),
			paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0, 1)),
			follow INTEGER NOT NULL DEFAULT 1 CHECK (follow IN (0, 1))
		) STRICT;
		CREATE TABLE presentation_attendance (
			session_id TEXT NOT NULL REFERENCES presentation_sessions (id),
			enrollment_id TEXT NOT NULL REFERENCES enrollments (id),
			added_at TEXT NOT NULL,
			added_by TEXT NOT NULL,
			PRIMARY KEY (session_id, enrollment_id)
		) STRICT;
		CREATE INDEX presentation_attendance_enrollment ON presentation_attendance (enrollment_id);
		CREATE TABLE presentation_coverage (
			id TEXT PRIMARY KEY,
			session_id TEXT NOT NULL,
			enrollment_id TEXT NOT NULL,
			topic_id TEXT NOT NULL,
			slide_id TEXT NOT NULL,
			state TEXT NOT NULL CHECK (state IN ('covered', 'not_covered')),
			covered_on TEXT NOT NULL,
			notes TEXT NOT NULL DEFAULT '',
			reason TEXT NOT NULL DEFAULT '',
			recorded_at TEXT NOT NULL,
			recorded_by TEXT NOT NULL,
			FOREIGN KEY (session_id, enrollment_id) REFERENCES presentation_attendance (session_id, enrollment_id)
		) STRICT;
		CREATE INDEX presentation_coverage_enrollment ON presentation_coverage (enrollment_id, recorded_at);
		CREATE TABLE presentation_displays (
			token_hash TEXT PRIMARY KEY,
			session_id TEXT NOT NULL REFERENCES presentation_sessions (id),
			created_at TEXT NOT NULL,
			expires_at TEXT NOT NULL,
			revoked_at TEXT
		) STRICT;
		CREATE INDEX presentation_displays_session ON presentation_displays (session_id);`
	},
	{
		id: 8,
		name: 'session_identity',
		// How a session was opened, so changing the sign-in method or the allowed account ends it.
		sql: `ALTER TABLE sessions ADD COLUMN identity TEXT NOT NULL DEFAULT 'password';`
	},
	{
		id: 9,
		name: 'training_log',
		// Append-only: each row is one revision of a record, and the highest revision of an entry applies.
		// Clock times are kept as entered with their time zone; starts_at and ends_at are the same moments in UTC.
		sql: `CREATE TABLE training_log (
			id TEXT PRIMARY KEY,
			entry_id TEXT NOT NULL,
			revision INTEGER NOT NULL CHECK (revision > 0),
			group_id TEXT NOT NULL,
			enrollment_id TEXT NOT NULL REFERENCES enrollments (id),
			kind TEXT NOT NULL CHECK (kind IN ('session', 'external_total', 'credit', 'activity', 'evaluation')),
			state TEXT NOT NULL CHECK (state IN ('pending', 'verified', 'void')),
			phase TEXT NOT NULL CHECK (phase IN ('dmc', 'idc', 'iec')),
			category TEXT NOT NULL DEFAULT '' CHECK (category IN ('', 'academic', 'confined', 'open', 'excluded')),
			on_date TEXT NOT NULL,
			covers_from TEXT,
			start_time TEXT,
			end_time TEXT,
			next_day INTEGER NOT NULL DEFAULT 0 CHECK (next_day IN (0, 1)),
			time_zone TEXT NOT NULL,
			starts_at TEXT,
			ends_at TEXT,
			minutes INTEGER CHECK (minutes > 0),
			direct_minutes INTEGER NOT NULL DEFAULT 0 CHECK (direct_minutes >= 0),
			separate INTEGER NOT NULL DEFAULT 0 CHECK (separate IN (0, 1)),
			title TEXT NOT NULL,
			site TEXT NOT NULL DEFAULT '',
			environment TEXT NOT NULL DEFAULT '',
			participation TEXT NOT NULL DEFAULT '',
			activities TEXT NOT NULL DEFAULT '',
			depth REAL,
			depth_unit TEXT NOT NULL DEFAULT '' CHECK (depth_unit IN ('', 'm', 'ft')),
			lesson TEXT NOT NULL DEFAULT '' CHECK (lesson IN ('', 'academic', 'confined', 'open')),
			subject TEXT NOT NULL DEFAULT '',
			full_lesson INTEGER NOT NULL DEFAULT 0 CHECK (full_lesson IN (0, 1)),
			result TEXT NOT NULL DEFAULT '' CHECK (result IN ('', 'passed', 'more_work')),
			score TEXT NOT NULL DEFAULT '',
			remediation TEXT NOT NULL DEFAULT '',
			professional TEXT NOT NULL DEFAULT '',
			professional_member TEXT NOT NULL DEFAULT '',
			professional_role TEXT NOT NULL DEFAULT '',
			notes TEXT NOT NULL DEFAULT '',
			verifier TEXT NOT NULL DEFAULT '',
			verifier_member TEXT NOT NULL DEFAULT '',
			method TEXT NOT NULL DEFAULT '' CHECK (method IN ('', 'observed', 'reviewed_original', 'paper_signoff', 'external_record')),
			verified_on TEXT,
			reason TEXT NOT NULL DEFAULT '',
			recorded_at TEXT NOT NULL,
			recorded_by TEXT NOT NULL,
			UNIQUE (entry_id, revision),
			CHECK (direct_minutes <= coalesce(minutes, 0)),
			CHECK ((state = 'verified') = (verified_on IS NOT NULL))
		) STRICT;
		CREATE INDEX training_log_enrollment ON training_log (enrollment_id, on_date);
		CREATE TABLE training_log_evidence (
			log_id TEXT NOT NULL REFERENCES training_log (id),
			document_id TEXT NOT NULL REFERENCES documents (id),
			PRIMARY KEY (log_id, document_id)
		) STRICT;
		ALTER TABLE verifications ADD COLUMN value_minutes INTEGER;`
	},
	{
		id: 10,
		name: 'document_names',
		// The trainer's own name for a document; null shows a default. The original file name never changes.
		// Every later change of name is a row in document_renames, which is append-only.
		sql: `ALTER TABLE documents ADD COLUMN name TEXT CHECK (name <> '');
		CREATE TABLE document_renames (
			id INTEGER PRIMARY KEY,
			document_id TEXT NOT NULL REFERENCES documents (id),
			from_name TEXT,
			to_name TEXT,
			renamed_at TEXT NOT NULL,
			renamed_by TEXT NOT NULL,
			CHECK (from_name IS NOT to_name)
		) STRICT;
		CREATE INDEX document_renames_document ON document_renames (document_id);`
	}
];

export const latestSchemaVersion = Math.max(...migrations.map((m) => m.id));

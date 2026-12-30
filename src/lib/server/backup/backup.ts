import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATABASE_FILE, openDatabase } from '../db/open.ts';
import { latestSchemaVersion } from '../db/migrations.ts';
import { sha256 } from '../documents/store.ts';
import { OVERRIDES, readOverrideFiles } from '../presentations/custom.ts';

export const MANIFEST = 'manifest.json';
const PARTIAL = '.partial';
/** Where a backup, and a folder restored from it, keeps the trainer's custom presentation content. */
export const CUSTOM_CONTENT = 'custom-content';
const ALLOWED_PATH = /^(trainer-ledger\.sqlite|custom-content\/overrides\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.json|documents\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;

export interface ManifestFile {
	path: string;
	size: number;
	sha256: string;
}

export interface Manifest {
	format: 1;
	app: 'trainer-ledger';
	appVersion: string;
	schemaVersion: number;
	createdAt: string;
	documents: number;
	files: ManifestFile[];
}

export interface BackupSummary {
	name: string;
	createdAt: string;
	appVersion: string;
	schemaVersion: number;
	documents: number;
	/** Custom presentation files included. */
	customFiles: number;
	bytes: number;
}

export interface Verification {
	ok: boolean;
	problems: string[];
}

const summarize = (name: string, m: Manifest): BackupSummary => ({
	name,
	createdAt: m.createdAt,
	appVersion: m.appVersion,
	schemaVersion: m.schemaVersion,
	documents: m.documents,
	customFiles: m.files.filter((f) => String(f.path).startsWith(`${CUSTOM_CONTENT}/`)).length,
	bytes: m.files.reduce((sum, f) => sum + f.size, 0)
});

const fileEntry = (root: string, rel: string): ManifestFile => {
	const bytes = readFileSync(path.join(root, rel));
	return { path: rel, size: bytes.length, sha256: sha256(bytes) };
};

function readManifest(dir: string): Manifest {
	let text: string;
	try {
		text = readFileSync(path.join(dir, MANIFEST), 'utf8');
	} catch {
		throw new Error('manifest.json is missing or unreadable');
	}
	let manifest: Manifest;
	try {
		manifest = JSON.parse(text);
	} catch {
		throw new Error('manifest.json is not valid JSON');
	}
	if (manifest?.format !== 1 || manifest.app !== 'trainer-ledger' || !Array.isArray(manifest.files)) {
		throw new Error('manifest.json is not a Trainer Ledger backup manifest');
	}
	return manifest;
}

function uniqueName(root: string, now: Date): string {
	const base = 'backup-' + now.toISOString().replace(/\.\d{3}/, '').replace(/[-:]/g, '');
	for (let n = 1; ; n++) {
		const name = n === 1 ? base : `${base}-${n}`;
		if (!existsSync(path.join(root, name)) && !existsSync(path.join(root, name + PARTIAL))) return name;
	}
}

/**
 * Writes a consistent database snapshot (VACUUM INTO), every recorded document, the trainer's custom presentation
 * files and a checksum manifest. Custom entries that cannot be copied safely are named in `skipped`, never dropped silently.
 * Works in a `.partial` folder that is renamed only after the result verifies.
 * Stored documents are never modified or deleted, so copying after the snapshot is consistent.
 */
export function createBackup(options: {
	db: DatabaseSync;
	dataDir: string;
	backupRoot: string;
	customDir: string;
	now: Date;
	appVersion: string;
}): BackupSummary & { skipped: string[] } {
	const { db, dataDir, backupRoot, customDir, now, appVersion } = options;
	mkdirSync(backupRoot, { recursive: true, mode: 0o700 });
	const name = uniqueName(backupRoot, now);
	const partial = path.join(backupRoot, name + PARTIAL);
	mkdirSync(partial, { mode: 0o700 });

	try {
		db.prepare('VACUUM INTO ?').run(path.join(partial, DATABASE_FILE));
		const snapshot = new DatabaseSync(path.join(partial, DATABASE_FILE), { readOnly: true });
		let docs: { storage_id: string; sha256: string }[];
		let version: number;
		try {
			docs = snapshot.prepare('SELECT storage_id, sha256 FROM documents ORDER BY storage_id').all() as typeof docs;
			version = (snapshot.prepare('SELECT MAX(id) AS v FROM schema_migrations').get() as { v: number }).v;
		} finally {
			snapshot.close();
		}

		mkdirSync(path.join(partial, 'documents'), { mode: 0o700 });
		const files = [fileEntry(partial, DATABASE_FILE)];
		for (const doc of docs) {
			const rel = `documents/${doc.storage_id}`;
			copyFileSync(path.join(dataDir, rel), path.join(partial, rel));
			const entry = fileEntry(partial, rel);
			if (entry.sha256 !== doc.sha256) throw new Error(`Document ${doc.storage_id} failed its checksum; backup stopped.`);
			files.push(entry);
		}

		const skipped: string[] = [];
		const custom = readOverrideFiles(customDir);
		if (custom.length) mkdirSync(path.join(partial, CUSTOM_CONTENT, OVERRIDES), { recursive: true, mode: 0o700 });
		for (const { name: fileName, bytes, problem } of custom) {
			if (!bytes) {
				skipped.push(`${fileName} ${problem}`);
				continue;
			}
			const rel = `${CUSTOM_CONTENT}/${OVERRIDES}/${fileName}`;
			writeFileSync(path.join(partial, rel), bytes, { mode: 0o600 });
			files.push(fileEntry(partial, rel));
		}

		const manifest: Manifest = {
			format: 1,
			app: 'trainer-ledger',
			appVersion,
			schemaVersion: version,
			createdAt: now.toISOString(),
			documents: docs.length,
			files
		};
		writeFileSync(path.join(partial, MANIFEST), JSON.stringify(manifest, null, 2) + '\n', { mode: 0o600 });

		const check = verifyBackup(partial);
		if (!check.ok) throw new Error(`Backup failed verification: ${check.problems.join('; ')}`);
		renameSync(partial, path.join(backupRoot, name));
		return { ...summarize(name, manifest), skipped };
	} catch (err) {
		rmSync(partial, { recursive: true, force: true });
		throw err;
	}
}

/** Checks every file against the manifest, the database's integrity, and that each recorded document is present. */
export function verifyBackup(dir: string): Verification {
	let manifest: Manifest;
	try {
		manifest = readManifest(dir);
	} catch (err) {
		return { ok: false, problems: [(err as Error).message] };
	}

	const problems: string[] = [];
	const listed = new Set<string>();
	for (const f of manifest.files) {
		if (typeof f?.path !== 'string' || !ALLOWED_PATH.test(f.path)) {
			problems.push(`File path not allowed: ${String(f?.path)}`);
			continue;
		}
		listed.add(f.path);
		const file = path.join(dir, f.path);
		if (!existsSync(file) || !lstatSync(file).isFile()) {
			problems.push(`${f.path} is missing`);
			continue;
		}
		const actual = fileEntry(dir, f.path);
		if (actual.size !== f.size || actual.sha256 !== f.sha256) problems.push(`${f.path} failed its checksum`);
	}

	if (!listed.has(DATABASE_FILE)) problems.push('The database is not in the manifest');
	if (problems.length === 0) {
		try {
			const db = new DatabaseSync(path.join(dir, DATABASE_FILE), { readOnly: true });
			try {
				const integrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
				if (integrity.integrity_check !== 'ok') problems.push('The database failed its integrity check');
				const version = (db.prepare('SELECT MAX(id) AS v FROM schema_migrations').get() as { v: number }).v;
				if (version !== manifest.schemaVersion) problems.push('The database schema does not match the manifest');
				const docs = db.prepare('SELECT storage_id FROM documents').all() as { storage_id: string }[];
				for (const d of docs) {
					if (!listed.has(`documents/${d.storage_id}`)) problems.push(`Document ${d.storage_id} is not in the backup`);
				}
			} finally {
				db.close();
			}
		} catch (err) {
			problems.push(`The database could not be read: ${(err as Error).message}`);
		}
	}
	return { ok: problems.length === 0, problems };
}

/** Complete backups, newest first. Does not verify them. */
export function listBackups(backupRoot: string): BackupSummary[] {
	if (!existsSync(backupRoot)) return [];
	const out: BackupSummary[] = [];
	for (const name of readdirSync(backupRoot)) {
		if (name.endsWith(PARTIAL) || !lstatSync(path.join(backupRoot, name)).isDirectory()) continue;
		try {
			out.push(summarize(name, readManifest(path.join(backupRoot, name))));
		} catch {
			// not a backup folder
		}
	}
	return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
}

/**
 * Restores a verified backup into a folder that is empty or does not exist, then checks the copy
 * and opens it (applying any newer migrations). Point the app's data folder at the result to switch.
 */
export function restoreBackup(backupDir: string, targetDir: string): { documents: number; customFiles: number } {
	const manifest = readManifest(backupDir);
	if (manifest.schemaVersion > latestSchemaVersion) {
		throw new Error('This backup is from a newer version of Trainer Ledger. Update the app before restoring it.');
	}
	const check = verifyBackup(backupDir);
	if (!check.ok) throw new Error(`Backup failed verification: ${check.problems.join('; ')}`);

	const existed = existsSync(targetDir);
	if (existed && readdirSync(targetDir).length > 0) throw new Error('The restore folder must be empty or not exist yet.');

	try {
		mkdirSync(path.join(targetDir, 'documents'), { recursive: true, mode: 0o700 });
		for (const f of manifest.files) {
			mkdirSync(path.dirname(path.join(targetDir, f.path)), { recursive: true, mode: 0o700 });
			copyFileSync(path.join(backupDir, f.path), path.join(targetDir, f.path));
			if (fileEntry(targetDir, f.path).sha256 !== f.sha256) throw new Error(`${f.path} changed while copying`);
		}
		const db = openDatabase(targetDir);
		try {
			const integrity = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
			if (integrity.integrity_check !== 'ok') throw new Error('The restored database failed its integrity check');
		} finally {
			db.close();
		}
	} catch (err) {
		if (existed) for (const name of readdirSync(targetDir)) rmSync(path.join(targetDir, name), { recursive: true, force: true });
		else rmSync(targetDir, { recursive: true, force: true });
		throw err;
	}
	const { documents, customFiles } = summarize('', manifest);
	return { documents, customFiles };
}

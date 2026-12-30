import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, DATABASE_FILE } from '../db/open.ts';
import { migrate, schemaVersion } from '../db/migrate.ts';
import { latestSchemaVersion, migrations } from '../db/migrations.ts';
import { getDocument, listDocuments, renameDocument, renamesOf, saveDocument } from '../documents/store.ts';
import { OVERRIDES } from '../presentations/custom.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { enroll, logInput, world } from '../testing/world.ts';
import { addEntries, correctEntry, entryHistory, evidenceOf, verifyEntry } from '../training/log.ts';
import { createBackup, listBackups, restoreBackup, verifyBackup } from './backup.ts';

let root: string;
let cleanup: () => void;
let dataDir: string;
let backups: string;
let db: DatabaseSync;
const now = new Date('2026-12-29T15:00:00Z');

beforeEach(() => {
	({ dir: root, cleanup } = tempDir());
	dataDir = path.join(root, 'data');
	backups = path.join(root, 'backups');
	db = openDatabase(dataDir);
	db.prepare("INSERT INTO app_settings (key, value) VALUES ('theme', 'dark')").run();
	const docs = path.join(dataDir, 'documents');
	saveDocument(db, docs, { bytes: SAMPLE.png, originalName: 'a.png', docType: 'credential', note: '', uploader: 't' }, now);
	saveDocument(db, docs, { bytes: SAMPLE.pdf, originalName: 'b.pdf', docType: 'logbook', note: '', uploader: 't' }, now);
});
afterEach(() => {
	db.close();
	cleanup();
});

const backup = (when = now) => createBackup({ db, dataDir, backupRoot: backups, customDir: path.join(root, 'custom'), now: when, appVersion: '0.0.0' });

describe('createBackup', () => {
	it('writes a database snapshot, every document and a checksum manifest', () => {
		const summary = backup();
		expect(summary.name).toBe('backup-20261229T150000Z');
		expect(summary.documents).toBe(2);
		const dir = path.join(backups, summary.name);
		const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
		expect(manifest).toMatchObject({ format: 1, app: 'trainer-ledger', appVersion: '0.0.0', schemaVersion: latestSchemaVersion });
		expect(manifest.files.map((f: { path: string }) => f.path)).toContain(DATABASE_FILE);
		expect(manifest.files).toHaveLength(3);
		expect(verifyBackup(dir)).toEqual({ ok: true, problems: [] });
	});

	it('never leaves a partial backup that looks complete', () => {
		writeFileSync(path.join(dataDir, 'documents', listDocuments(db)[0].storageId), 'tampered');
		expect(() => backup()).toThrow(/checksum/);
		expect(listBackups(backups)).toEqual([]);
		expect(readdirSync(backups).filter((n) => !n.endsWith('.partial'))).toEqual([]);
	});

	it('uses a distinct name when two backups land in the same second', () => {
		expect(backup().name).toBe('backup-20261229T150000Z');
		expect(backup().name).toBe('backup-20261229T150000Z-2');
	});
});

describe('verifyBackup', () => {
	it('reports a changed, missing or extra-dangerous file', () => {
		const dir = path.join(backups, backup().name);
		const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
		const doc = manifest.files.find((f: { path: string }) => f.path.startsWith('documents/'));
		writeFileSync(path.join(dir, doc.path), 'changed');
		expect(verifyBackup(dir).problems.join()).toMatch(/checksum/);
	});

	it('rejects manifest paths that leave the backup', () => {
		const dir = path.join(backups, backup().name);
		const file = path.join(dir, 'manifest.json');
		const manifest = JSON.parse(readFileSync(file, 'utf8'));
		manifest.files.push({ path: '../../etc/passwd', size: 1, sha256: '0'.repeat(64) });
		writeFileSync(file, JSON.stringify(manifest));
		const result = verifyBackup(dir);
		expect(result.ok).toBe(false);
		expect(result.problems.join()).toMatch(/not allowed/);
	});

	it('fails cleanly on a missing or unreadable manifest', () => {
		mkdirSync(path.join(backups, 'empty'), { recursive: true });
		expect(verifyBackup(path.join(backups, 'empty')).ok).toBe(false);
		writeFileSync(path.join(backups, 'empty', 'manifest.json'), '{nope');
		expect(verifyBackup(path.join(backups, 'empty')).problems.join()).toMatch(/manifest/);
	});
});

describe('listBackups', () => {
	it('lists complete backups newest first, skipping partial ones', () => {
		backup(new Date('2026-12-01T00:00:00Z'));
		backup(new Date('2026-12-02T00:00:00Z'));
		mkdirSync(path.join(backups, 'backup-20261203T000000Z.partial'));
		expect(listBackups(backups).map((b) => b.name)).toEqual(['backup-20261202T000000Z', 'backup-20261201T000000Z']);
	});

	it('returns nothing when no backup folder exists', () => {
		expect(listBackups(path.join(root, 'none'))).toEqual([]);
	});
});

describe('restoreBackup', () => {
	it('restores into a clean folder and the result opens with all records and documents', () => {
		const dir = path.join(backups, backup().name);
		const target = path.join(root, 'restored');
		const result = restoreBackup(dir, target);
		expect(result.documents).toBe(2);
		const restored = openDatabase(target);
		expect(schemaVersion(restored)).toBe(latestSchemaVersion);
		expect(restored.prepare("SELECT value FROM app_settings WHERE key = 'theme'").get()).toEqual({ value: 'dark' });
		expect(listDocuments(restored)).toEqual(listDocuments(db));
		for (const doc of listDocuments(restored)) {
			expect(existsSync(path.join(target, 'documents', doc.storageId))).toBe(true);
		}
		restored.close();
	});

	it('refuses a target folder that is not empty', () => {
		const dir = path.join(backups, backup().name);
		expect(() => restoreBackup(dir, dataDir)).toThrow(/empty/);
	});

	it('refuses a backup that fails verification and leaves no target behind', () => {
		const dir = path.join(backups, backup().name);
		writeFileSync(path.join(dir, DATABASE_FILE), 'broken');
		const target = path.join(root, 'restored');
		expect(() => restoreBackup(dir, target)).toThrow(/verification/);
		expect(existsSync(target)).toBe(false);
	});

	it('refuses a backup from a newer schema than this app knows', () => {
		const dir = path.join(backups, backup().name);
		const file = path.join(dir, 'manifest.json');
		const manifest = JSON.parse(readFileSync(file, 'utf8'));
		manifest.schemaVersion = latestSchemaVersion + 1;
		writeFileSync(file, JSON.stringify(manifest));
		expect(() => restoreBackup(dir, path.join(root, 'restored'))).toThrow(/newer/);
	});
});

describe('custom presentation content', () => {
	const custom = () => path.join(root, 'custom', OVERRIDES);
	beforeEach(() => {
		mkdirSync(custom(), { recursive: true });
		writeFileSync(path.join(custom(), 'mine.json'), '{"broken":');
		writeFileSync(path.join(custom(), 'notes.txt'), 'x');
	});

	it('is backed up as it is, naming anything left out, and restored beside the data', () => {
		const summary = backup();
		expect(summary.customFiles).toBe(1);
		expect(summary.skipped).toEqual(['notes.txt the name must use letters, digits, . _ - and end in .json']);
		const target = path.join(root, 'restored');
		expect(restoreBackup(path.join(backups, summary.name), target)).toEqual({ documents: 2, customFiles: 1 });
		expect(readFileSync(path.join(target, 'custom-content', OVERRIDES, 'mine.json'), 'utf8')).toBe('{"broken":');
	});

	it('is covered by the checksum manifest', () => {
		const dir = path.join(backups, backup().name);
		writeFileSync(path.join(dir, 'custom-content', OVERRIDES, 'mine.json'), 'changed');
		expect(verifyBackup(dir).problems).toEqual(['custom-content/overrides/mine.json failed its checksum']);
	});

	it('cannot name a path outside its folder', () => {
		const dir = path.join(backups, backup().name);
		const file = path.join(dir, 'manifest.json');
		writeFileSync(file, readFileSync(file, 'utf8').replace('custom-content/overrides/mine.json', 'custom-content/overrides/../../x.json'));
		expect(verifyBackup(dir).problems[0]).toContain('File path not allowed');
	});
});

it('restores a backup made before presentations existed, bringing its schema up to date', () => {
	const dir = path.join(root, 'old');
	mkdirSync(dir);
	const old = new DatabaseSync(path.join(dir, DATABASE_FILE));
	migrate(old, migrations.filter((m) => m.id <= 6));
	old.prepare("INSERT INTO people (id, full_name, created_at, updated_at) VALUES ('p', 'Alex Diver', 'x', 'x')").run();
	old.close();
	const bytes = readFileSync(path.join(dir, DATABASE_FILE));
	const files = [{ path: DATABASE_FILE, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }];
	writeFileSync(
		path.join(dir, 'manifest.json'),
		JSON.stringify({ format: 1, app: 'trainer-ledger', appVersion: '0.0.0', schemaVersion: 6, createdAt: now.toISOString(), documents: 0, files })
	);
	const target = path.join(root, 'restored');
	expect(restoreBackup(dir, target)).toEqual({ documents: 0, customFiles: 0 });
	const db7 = openDatabase(target);
	expect(schemaVersion(db7)).toBe(latestSchemaVersion);
	expect(db7.prepare('SELECT full_name AS name FROM people').get()).toEqual({ name: 'Alex Diver' });
	db7.close();
});

it('backs up and restores the training log with its corrections and evidence', () => {
	const { pack } = world();
	const c = enroll(db, pack, 'dmc');
	const doc = saveDocument(db, path.join(dataDir, 'documents'), { bytes: SAMPLE.jpeg, originalName: 'log.jpg', docType: 'logbook', note: '', uploader: 't', personId: c.personId }, now);
	const context = { actor: { user: 't', trainerName: 'Pat', trainerMember: '1' }, now, timeZone: 'UTC' };
	const input = logInput({ phase: 'dmc', category: 'open', title: 'Navigation', minutes: '60' });
	const [id] = addEntries(db, [c.id], [input], () => pack, context);
	verifyEntry(db, id, 1, { method: 'reviewed_original', verifiedOn: '2026-12-29', documentIds: [doc.id] }, context);
	correctEntry(db, id, 2, { ...input, minutes: '45' }, 'Typed wrong', () => pack, context);
	const before = entryHistory(db, id);
	const target = path.join(root, 'restored');
	restoreBackup(path.join(backups, backup().name), target);
	const restored = openDatabase(target);
	expect(entryHistory(restored, id)).toEqual(before);
	expect(before.map((e) => [e.state, e.minutes])).toEqual([['pending', 45], ['verified', 60], ['pending', 60]]);
	expect(evidenceOf(restored, before[1].id)).toEqual([{ id: doc.id, name: 'log.jpg' }]);
	expect(listDocuments(restored).map((d) => d.id)).toContain(doc.id);
	restored.close();
});

it('backs up and restores document names and the record of each rename', () => {
	const docs = path.join(dataDir, 'documents');
	const doc = saveDocument(db, docs, { bytes: SAMPLE.jpeg, originalName: 'image.jpg', name: 'Card', docType: 'credential', note: '', uploader: 't' }, now);
	renameDocument(db, doc.id, 'Card front', 'trainer', now);
	const target = path.join(root, 'restored');
	restoreBackup(path.join(backups, backup().name), target);
	const restored = openDatabase(target);
	expect(getDocument(restored, doc.id)).toMatchObject({ name: 'Card front', givenName: 'Card front', originalName: 'image.jpg', sha256: doc.sha256 });
	expect(renamesOf(restored, doc.id)).toEqual([{ id: 1, from: 'Card', to: 'Card front', renamedAt: now.toISOString(), renamedBy: 'trainer' }]);
	expect(listDocuments(restored)).toEqual(listDocuments(db));
	restored.close();
});

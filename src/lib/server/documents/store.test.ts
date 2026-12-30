import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../db/migrate.ts';
import { migrations } from '../db/migrations.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import {
	DocumentError,
	MAX_DOCUMENT_BYTES,
	cleanupStorage,
	getDocument,
	listDocuments,
	readDocumentFile,
	renameDocument,
	renamesOf,
	saveDocument,
	type SaveInput
} from './store.ts';

let db: DatabaseSync;
let docs: string;
let cleanup: () => void;
const now = new Date('2026-12-29T15:00:00Z');
const input = (over: Partial<SaveInput> = {}): SaveInput => ({
	bytes: SAMPLE.png,
	originalName: 'card.png',
	docType: 'credential',
	note: '',
	uploader: 'trainer',
	...over
});

beforeEach(() => {
	db = new DatabaseSync(':memory:');
	migrate(db, migrations);
	const t = tempDir();
	docs = path.join(t.dir, 'documents');
	cleanup = t.cleanup;
});
afterEach(() => cleanup());

describe('saveDocument', () => {
	it('stores the original bytes under a generated id with metadata', () => {
		const doc = saveDocument(db, docs, input({ originalName: '../x/card.png', note: ' front ' }), now);
		expect(doc).toMatchObject({
			docType: 'credential',
			originalName: 'card.png',
			mediaType: 'image/png',
			sizeBytes: SAMPLE.png.length,
			note: 'front',
			uploadedBy: 'trainer',
			uploadedAt: '2026-12-29T15:00:00.000Z',
			status: 'unverified',
			replacesId: null
		});
		expect(doc.sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(readdirSync(docs).filter((f) => f !== '.tmp')).toEqual([doc.storageId]);
		expect(readDocumentFile(docs, doc).equals(SAMPLE.png)).toBe(true);
		expect(getDocument(db, doc.id)).toEqual(doc);
	});

	it('rejects unsafe or unknown file types, oversized files and bad fields', () => {
		expect(() => saveDocument(db, docs, input({ bytes: SAMPLE.svg }), now)).toThrow(DocumentError);
		expect(() => saveDocument(db, docs, input({ bytes: SAMPLE.html }), now)).toThrow(/JPEG, PNG/);
		const big = Buffer.concat([SAMPLE.pdf, Buffer.alloc(MAX_DOCUMENT_BYTES)]);
		expect(() => saveDocument(db, docs, input({ bytes: big }), now)).toThrow(/25 MB/);
		expect(() => saveDocument(db, docs, input({ docType: 'nonsense' }), now)).toThrow(/type/);
		expect(() => saveDocument(db, docs, input({ note: 'x'.repeat(501) }), now)).toThrow(/500/);
		expect(() => saveDocument(db, docs, input({ bytes: Buffer.alloc(0) }), now)).toThrow(/empty/);
		expect(listDocuments(db)).toEqual([]);
	});

	it('leaves no file behind when the database write fails', () => {
		db.exec(`CREATE TRIGGER boom BEFORE INSERT ON documents BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
		expect(() => saveDocument(db, docs, input(), now)).toThrow(/disk full/);
		expect(existsSync(docs) ? readdirSync(docs).filter((f) => f !== '.tmp') : []).toEqual([]);
		expect(existsSync(path.join(docs, '.tmp')) ? readdirSync(path.join(docs, '.tmp')) : []).toEqual([]);
	});

	it('replaces a document with a new linked record and keeps the old one', () => {
		const first = saveDocument(db, docs, input(), now);
		const second = saveDocument(db, docs, input({ bytes: SAMPLE.pdf, originalName: 'card.pdf', replacesId: first.id }), now);
		expect(second.replacesId).toBe(first.id);
		expect(getDocument(db, first.id)?.status).toBe('superseded');
		expect(readDocumentFile(docs, first).equals(SAMPLE.png)).toBe(true);
		expect(() => saveDocument(db, docs, input({ replacesId: first.id }), now)).toThrow(/already been replaced/);
		expect(() => saveDocument(db, docs, input({ replacesId: 'missing' }), now)).toThrow(/not found/);
	});
});

describe('names', () => {
	it('stores a trimmed name beside the untouched original', () => {
		const doc = saveDocument(db, docs, input({ originalName: 'image.png', name: ' Card front ' }), now);
		expect(doc).toMatchObject({ name: 'Card front', givenName: 'Card front', originalName: 'image.png' });
		expect(doc.defaultName).toMatch(/^Certification or credential, 2026-12-/);
		expect(saveDocument(db, docs, input({ name: '  ' }), now)).toMatchObject({ name: 'card.png', givenName: null });
	});

	it('stores nothing when the name is not valid', () => {
		expect(() => saveDocument(db, docs, input({ name: 'a\u0007b' }), now)).toThrow(DocumentError);
		expect(() => saveDocument(db, docs, input({ name: 'x'.repeat(121) }), now)).toThrow(/120/);
		expect(listDocuments(db)).toEqual([]);
		expect(existsSync(docs)).toBe(false);
	});

	it('renames without touching the file or its original name, and records who and when', () => {
		const doc = saveDocument(db, docs, input({ originalName: 'image.png' }), now);
		const later = new Date('2026-12-30T10:00:00Z');
		const renamed = renameDocument(db, doc.id, ' Card front ', 'pat', later);
		expect(renamed).toEqual({ ...doc, name: 'Card front', givenName: 'Card front' });
		expect(readDocumentFile(docs, renamed).equals(SAMPLE.png)).toBe(true);
		renameDocument(db, doc.id, 'Card front', 'pat', later);
		expect(renameDocument(db, doc.id, '', 'pat', later)).toEqual(doc);
		expect(renamesOf(db, doc.id)).toEqual([
			{ id: 2, from: 'Card front', to: null, renamedAt: later.toISOString(), renamedBy: 'pat' },
			{ id: 1, from: null, to: 'Card front', renamedAt: later.toISOString(), renamedBy: 'pat' }
		]);
	});

	it('refuses a bad name or an unknown document, and leaves the name alone if the rename cannot be recorded', () => {
		const doc = saveDocument(db, docs, input({ name: 'Card' }), now);
		expect(() => renameDocument(db, doc.id, 'a\nb', 'pat', now)).toThrow(DocumentError);
		expect(() => renameDocument(db, 'missing', 'x', 'pat', now)).toThrow(/not found/);
		db.exec(`CREATE TRIGGER boom BEFORE INSERT ON document_renames BEGIN SELECT RAISE(ABORT, 'disk full'); END`);
		expect(() => renameDocument(db, doc.id, 'Other', 'pat', now)).toThrow(/disk full/);
		expect(getDocument(db, doc.id)!.name).toBe('Card');
		expect(renamesOf(db, doc.id)).toEqual([]);
	});

	it('carries the given name to a replacement unless it is given another or cleared', () => {
		const replace = (over: Partial<SaveInput>) => {
			const old = saveDocument(db, docs, input({ name: 'Card' }), now);
			return saveDocument(db, docs, input({ originalName: 'new.png', replacesId: old.id, ...over }), now);
		};
		expect(replace({}).name).toBe('Card');
		expect(replace({ name: 'Card 2027' }).name).toBe('Card 2027');
		expect(replace({ name: '' }).name).toBe('new.png');
		const unnamed = saveDocument(db, docs, input(), now);
		expect(saveDocument(db, docs, input({ originalName: 'new.png', replacesId: unnamed.id }), now).name).toBe('new.png');
	});
});

describe('listDocuments', () => {
	it('lists newest first and hides superseded documents unless asked', () => {
		const a = saveDocument(db, docs, input(), new Date('2026-12-01T00:00:00Z'));
		const b = saveDocument(db, docs, input(), new Date('2026-12-02T00:00:00Z'));
		const c = saveDocument(db, docs, input({ replacesId: a.id }), new Date('2026-12-03T00:00:00Z'));
		expect(listDocuments(db).map((d) => d.id)).toEqual([c.id, b.id]);
		expect(listDocuments(db, { includeSuperseded: true }).map((d) => d.id)).toEqual([c.id, b.id, a.id]);
	});

	it('returns undefined for an unknown id', () => {
		expect(getDocument(db, 'nope')).toBeUndefined();
	});
});

describe('readDocumentFile', () => {
	it('refuses a symlink in place of the stored file', () => {
		const doc = saveDocument(db, docs, input(), now);
		const file = path.join(docs, doc.storageId);
		const outside = path.join(path.dirname(docs), 'outside');
		writeFileSync(outside, 'secret');
		rmSync(file);
		symlinkSync(outside, file);
		expect(() => readDocumentFile(docs, doc)).toThrow(/not a regular file/);
	});

	it('refuses a malformed storage id', () => {
		const doc = saveDocument(db, docs, input(), now);
		expect(() => readDocumentFile(docs, { ...doc, storageId: '../outside' })).toThrow(/storage id/);
	});

	it('detects a file whose contents changed', () => {
		const doc = saveDocument(db, docs, input(), now);
		writeFileSync(path.join(docs, doc.storageId), SAMPLE.jpeg);
		expect(() => readDocumentFile(docs, doc)).toThrow(/checksum/);
	});
});

describe('cleanupStorage', () => {
	it('removes leftover temp files and files with no record, keeping recorded ones', () => {
		const doc = saveDocument(db, docs, input(), now);
		mkdirSync(path.join(docs, '.tmp'), { recursive: true });
		writeFileSync(path.join(docs, '.tmp', 'half-written'), 'x');
		writeFileSync(path.join(docs, '00000000-0000-4000-8000-000000000000'), 'orphan');
		expect(cleanupStorage(db, docs)).toBe(2);
		expect(readdirSync(docs).sort()).toEqual(['.tmp', doc.storageId].sort());
		expect(readdirSync(path.join(docs, '.tmp'))).toEqual([]);
	});

	it('does nothing when the directory does not exist yet', () => {
		expect(cleanupStorage(db, docs)).toBe(0);
	});
});

import { existsSync, fstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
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
	openDocumentFile,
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
		expect(readFileSync(path.join(docs, doc.storageId)).equals(SAMPLE.png)).toBe(true);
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
		expect(readFileSync(path.join(docs, first.storageId)).equals(SAMPLE.png)).toBe(true);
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
		expect(readFileSync(path.join(docs, renamed.storageId)).equals(SAMPLE.png)).toBe(true);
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

describe('openDocumentFile', () => {
	const at = (doc: { storageId: string }) => path.join(docs, doc.storageId);
	/** Larger than any buffer on the way, and not a whole number of pieces. */
	const large = () => {
		const bytes = Buffer.alloc(5 * 1024 * 1024 + 123);
		for (let i = 0; i < bytes.length; i += 4) bytes.writeUInt32LE((i * 2654435761) >>> 0, Math.min(i, bytes.length - 4));
		SAMPLE.pdf.copy(bytes);
		return bytes;
	};
	/** How many times this process has the file open. */
	const timesOpen = (file: string) => {
		const { ino, dev } = statSync(file);
		return readdirSync('/dev/fd').filter((fd) => {
			try {
				const s = fstatSync(Number(fd));
				return s.ino === ino && s.dev === dev;
			} catch {
				return false;
			}
		}).length;
	};
	const read = async (body: ReadableStream<Uint8Array>) => Buffer.concat(await Array.fromAsync(body));

	it('gives the whole file in small pieces and its exact length, then closes it', async () => {
		const bytes = large();
		for (const content of [SAMPLE.png, bytes, bytes.subarray(0, 128 * 1024)]) {
			const doc = saveDocument(db, docs, input({ bytes: content }), now);
			const { size, body } = await openDocumentFile(docs, doc);
			expect(timesOpen(at(doc))).toBe(1);
			const pieces = await Array.fromAsync(body);
			expect(size).toBe(content.length);
			expect(Buffer.concat(pieces).equals(content)).toBe(true);
			expect(Math.max(...pieces.map((p) => p.length))).toBeLessThanOrEqual(64 * 1024);
			expect(timesOpen(at(doc))).toBe(0);
		}
	});

	it('reads no further than it is asked to, and closes when the reader leaves part way', async () => {
		const doc = saveDocument(db, docs, input({ bytes: large() }), now);
		const { body } = await openDocumentFile(docs, doc);
		const reader = body.getReader();
		await reader.read();
		// Had it read ahead, the end would already be in memory and this would not be noticed.
		writeFileSync(at(doc), Buffer.alloc(doc.sizeBytes));
		await reader.read();
		expect(timesOpen(at(doc))).toBe(1);
		const last = reader.read();
		await reader.cancel();
		await last;
		expect(timesOpen(at(doc))).toBe(0);
	});

	it('closes a file that was never read, as for a HEAD request', async () => {
		const doc = saveDocument(db, docs, input(), now);
		const { body } = await openDocumentFile(docs, doc);
		await body.cancel();
		expect(timesOpen(at(doc))).toBe(0);
	});

	it('sends the file it checked, also when another takes its place', async () => {
		const bytes = large();
		const doc = saveDocument(db, docs, input({ bytes }), now);
		const { body } = await openDocumentFile(docs, doc);
		writeFileSync(at(doc) + '.new', Buffer.alloc(bytes.length));
		renameSync(at(doc) + '.new', at(doc));
		expect((await read(body)).equals(bytes)).toBe(true);
	});

	it('never finishes a file that is changed or cut short while it is sent', async () => {
		for (const change of [(b: Buffer) => b.fill(1, b.length - 1), (b: Buffer) => b.subarray(0, 100_000)]) {
			const bytes = large();
			const doc = saveDocument(db, docs, input({ bytes }), now);
			const { body } = await openDocumentFile(docs, doc);
			writeFileSync(at(doc), change(Buffer.from(bytes)));
			let received = 0;
			await expect(
				(async () => {
					for await (const piece of body) received += piece.length;
				})()
			).rejects.toThrow(/changed while it was being sent/);
			expect(received).toBeLessThan(bytes.length);
			expect(timesOpen(at(doc))).toBe(0);
		}
	});

	it('refuses a damaged file, of the same length or not, before any of it is given', async () => {
		const bytes = large();
		const damaged = Buffer.from(bytes);
		damaged[bytes.length - 1] ^= 1;
		for (const content of [damaged, bytes.subarray(1), Buffer.concat([bytes, Buffer.of(0)]), Buffer.alloc(0)]) {
			const doc = saveDocument(db, docs, input({ bytes }), now);
			writeFileSync(at(doc), content);
			await expect(openDocumentFile(docs, doc)).rejects.toThrow(/checksum/);
			expect(timesOpen(at(doc))).toBe(0);
		}
	});

	it('refuses a symlink or folder in place of the stored file, and one that is missing', async () => {
		const doc = saveDocument(db, docs, input(), now);
		const outside = path.join(path.dirname(docs), 'outside');
		writeFileSync(outside, SAMPLE.png);
		rmSync(at(doc));
		symlinkSync(outside, at(doc));
		await expect(openDocumentFile(docs, doc)).rejects.toThrow(/not a regular file/);
		rmSync(at(doc));
		mkdirSync(at(doc));
		await expect(openDocumentFile(docs, doc)).rejects.toThrow(/not a regular file/);
		rmSync(at(doc), { recursive: true });
		await expect(openDocumentFile(docs, doc)).rejects.toThrow(/ENOENT/);
	});

	it('refuses a malformed storage id', async () => {
		const doc = saveDocument(db, docs, input(), now);
		await expect(openDocumentFile(docs, { ...doc, storageId: '../outside' })).rejects.toThrow(/storage id/);
	});

	it('stops checking when the request is cancelled', async () => {
		const doc = saveDocument(db, docs, input({ bytes: large() }), now);
		const request = new AbortController();
		const opening = openDocumentFile(docs, doc, request.signal);
		request.abort();
		await expect(opening).rejects.toThrow(/abort/i);
		expect(timesOpen(at(doc))).toBe(0);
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

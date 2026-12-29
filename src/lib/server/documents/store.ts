import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, rmSync, writeSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { detectMediaType, safeDisplayName } from './filetype.ts';
import { isDocumentType, type DocumentStatus, type DocumentType } from './types.ts';

export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
export const MAX_NOTE_LENGTH = 500;
const STORAGE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TMP = '.tmp';

/** A problem with the upload the user can fix; its message is safe to show. */
export class DocumentError extends Error {}

export interface DocumentRecord {
	id: string;
	storageId: string;
	docType: DocumentType;
	originalName: string;
	mediaType: string;
	sizeBytes: number;
	sha256: string;
	note: string;
	uploadedAt: string;
	uploadedBy: string;
	status: DocumentStatus;
	replacesId: string | null;
	candidateId: string | null;
}

export interface SaveInput {
	bytes: Uint8Array;
	originalName: string;
	docType: string;
	note: string;
	uploader: string;
	replacesId?: string;
	candidateId?: string;
}

interface Row {
	id: string;
	storage_id: string;
	doc_type: DocumentType;
	original_name: string;
	media_type: string;
	size_bytes: number;
	sha256: string;
	note: string;
	uploaded_at: string;
	uploaded_by: string;
	status: DocumentStatus;
	replaces_id: string | null;
	candidate_id: string | null;
}

const toRecord = (r: Row): DocumentRecord => ({
	id: r.id,
	storageId: r.storage_id,
	docType: r.doc_type,
	originalName: r.original_name,
	mediaType: r.media_type,
	sizeBytes: r.size_bytes,
	sha256: r.sha256,
	note: r.note,
	uploadedAt: r.uploaded_at,
	uploadedBy: r.uploaded_by,
	status: r.status,
	replacesId: r.replaces_id,
	candidateId: r.candidate_id
});

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export function getDocument(db: DatabaseSync, id: string): DocumentRecord | undefined {
	const row = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as Row | undefined;
	return row && toRecord(row);
}

export function listDocuments(
	db: DatabaseSync,
	options: { includeSuperseded?: boolean; candidateId?: string } = {}
): DocumentRecord[] {
	const where: string[] = [];
	const args: string[] = [];
	if (!options.includeSuperseded) where.push("status <> 'superseded'");
	if (options.candidateId) {
		where.push('candidate_id = ?');
		args.push(options.candidateId);
	}
	const sql = `SELECT * FROM documents ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY uploaded_at DESC, rowid DESC`;
	const rows = db.prepare(sql).all(...args) as unknown as Row[];
	return rows.map(toRecord);
}

/** The document that replaced this one, if any. */
export function replacementOf(db: DatabaseSync, id: string): DocumentRecord | undefined {
	const row = db.prepare('SELECT * FROM documents WHERE replaces_id = ?').get(id) as Row | undefined;
	return row && toRecord(row);
}

function validate(db: DatabaseSync, input: SaveInput) {
	if (input.bytes.length === 0) throw new DocumentError('The file is empty.');
	if (input.bytes.length > MAX_DOCUMENT_BYTES) throw new DocumentError('Files can be at most 25 MB.');
	const mediaType = detectMediaType(input.bytes);
	if (!mediaType) throw new DocumentError('Upload a JPEG, PNG, WebP, HEIC or PDF file.');
	if (!isDocumentType(input.docType)) throw new DocumentError('Choose a document type.');
	const note = input.note.trim();
	if (note.length > MAX_NOTE_LENGTH) throw new DocumentError(`Notes can be at most ${MAX_NOTE_LENGTH} characters.`);
	if (input.replacesId !== undefined) {
		const old = getDocument(db, input.replacesId);
		if (!old) throw new DocumentError('The document being replaced was not found.');
		if (old.status === 'superseded') throw new DocumentError('That document has already been replaced.');
	}
	if (input.candidateId !== undefined && !db.prepare('SELECT 1 FROM candidates WHERE id = ?').get(input.candidateId)) {
		throw new DocumentError('Candidate not found.');
	}
	return { mediaType, note, docType: input.docType };
}

function writeDurably(file: string, bytes: Uint8Array) {
	const fd = openSync(file, 'wx', 0o600);
	try {
		writeSync(fd, bytes);
		fsyncSync(fd);
	} finally {
		closeSync(fd);
	}
}

/**
 * Stores the original bytes under a generated id, then records the metadata.
 * The file is complete on disk before the row exists, and removed if the row cannot be written,
 * so an interrupted upload never leaves a record without its file.
 */
export function saveDocument(db: DatabaseSync, docsDir: string, input: SaveInput, now: Date): DocumentRecord {
	const { mediaType, note, docType } = validate(db, input);
	const id = randomUUID();
	const storageId = randomUUID();
	const tmpDir = path.join(docsDir, TMP);
	mkdirSync(tmpDir, { recursive: true, mode: 0o700 });
	const tmp = path.join(tmpDir, storageId);
	const final = path.join(docsDir, storageId);

	try {
		writeDurably(tmp, input.bytes);
		renameSync(tmp, final);
	} finally {
		rmSync(tmp, { force: true });
	}

	db.exec('BEGIN IMMEDIATE');
	try {
		if (input.replacesId !== undefined) {
			const updated = db
				.prepare("UPDATE documents SET status = 'superseded' WHERE id = ? AND status <> 'superseded'")
				.run(input.replacesId);
			if (updated.changes === 0) throw new DocumentError('That document has already been replaced.');
		}
		db.prepare(
			`INSERT INTO documents (id, storage_id, doc_type, original_name, media_type, size_bytes, sha256, note, uploaded_at, uploaded_by, replaces_id, candidate_id)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).run(
			id,
			storageId,
			docType,
			safeDisplayName(input.originalName),
			mediaType,
			input.bytes.length,
			sha256(input.bytes),
			note,
			now.toISOString(),
			input.uploader,
			input.replacesId ?? null,
			input.candidateId ?? null
		);
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		rmSync(final, { force: true });
		throw err;
	}
	return getDocument(db, id)!;
}

/** The stored bytes, after checking the storage id, that the file is a regular file, and its checksum. */
export function readDocumentFile(docsDir: string, doc: Pick<DocumentRecord, 'storageId' | 'sha256'>): Buffer {
	if (!STORAGE_ID.test(doc.storageId)) throw new Error('Invalid storage id.');
	const file = path.join(docsDir, doc.storageId);
	if (!lstatSync(file).isFile()) throw new Error('Stored file is not a regular file.');
	const bytes = readFileSync(file);
	if (sha256(bytes) !== doc.sha256) throw new Error('Stored file failed its checksum.');
	return bytes;
}

/** Removes half-written uploads and stored files that have no record. Returns how many were removed. */
export function cleanupStorage(db: DatabaseSync, docsDir: string): number {
	if (!existsSync(docsDir)) return 0;
	let removed = 0;
	const tmpDir = path.join(docsDir, TMP);
	if (existsSync(tmpDir)) {
		for (const name of readdirSync(tmpDir)) {
			rmSync(path.join(tmpDir, name), { force: true, recursive: true });
			removed++;
		}
	}
	const known = new Set(
		(db.prepare('SELECT storage_id FROM documents').all() as { storage_id: string }[]).map((r) => r.storage_id)
	);
	for (const name of readdirSync(docsDir)) {
		if (STORAGE_ID.test(name) && !known.has(name)) {
			rmSync(path.join(docsDir, name), { force: true });
			removed++;
		}
	}
	return removed;
}

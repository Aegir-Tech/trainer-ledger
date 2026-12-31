import { createHash, randomUUID } from 'node:crypto';
import { closeSync, constants, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, writeSync } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { detectMediaType, safeDisplayName } from './filetype.ts';
import { defaultName, displayName, parseName } from './names.ts';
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
	/** What to show: the given name, or a default. */
	name: string;
	/** What is shown when no name is given. */
	defaultName: string;
	givenName: string | null;
	originalName: string;
	mediaType: string;
	sizeBytes: number;
	sha256: string;
	note: string;
	uploadedAt: string;
	uploadedBy: string;
	status: DocumentStatus;
	replacesId: string | null;
	personId: string | null;
}

export interface SaveInput {
	bytes: Uint8Array;
	originalName: string;
	/** Blank for none. When left out, a replacement keeps the name of the document it replaces. */
	name?: string;
	docType: string;
	note: string;
	uploader: string;
	replacesId?: string;
	personId?: string;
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
	person_id: string | null;
	name: string | null;
	part: number;
	parts: number;
}

/** Documents with their place among those uploaded together, which share a time, type and person. */
const SELECT = `SELECT d.*,
	(SELECT COUNT(*) FROM documents o WHERE o.uploaded_at = d.uploaded_at AND o.doc_type = d.doc_type AND o.person_id IS d.person_id AND o.rowid <= d.rowid) AS part,
	(SELECT COUNT(*) FROM documents o WHERE o.uploaded_at = d.uploaded_at AND o.doc_type = d.doc_type AND o.person_id IS d.person_id) AS parts
	FROM documents d`;

function toRecord(r: Row): DocumentRecord {
	const facts = {
		givenName: r.name,
		originalName: r.original_name,
		docType: r.doc_type,
		mediaType: r.media_type,
		uploadedAt: r.uploaded_at
	};
	const place = { part: r.part, parts: r.parts };
	return {
		...facts,
		name: displayName({ ...facts, ...place }),
		defaultName: defaultName({ ...facts, ...place }),
		id: r.id,
		storageId: r.storage_id,
		sizeBytes: r.size_bytes,
		sha256: r.sha256,
		note: r.note,
		uploadedBy: r.uploaded_by,
		status: r.status,
		replacesId: r.replaces_id,
		personId: r.person_id
	};
}

export const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export function getDocument(db: DatabaseSync, id: string): DocumentRecord | undefined {
	const row = db.prepare(`${SELECT} WHERE d.id = ?`).get(id) as Row | undefined;
	return row && toRecord(row);
}

export function listDocuments(
	db: DatabaseSync,
	options: { includeSuperseded?: boolean; personId?: string } = {}
): DocumentRecord[] {
	const where: string[] = [];
	const args: string[] = [];
	if (!options.includeSuperseded) where.push("d.status <> 'superseded'");
	if (options.personId) {
		where.push('d.person_id = ?');
		args.push(options.personId);
	}
	const sql = `${SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY d.uploaded_at DESC, d.rowid DESC`;
	const rows = db.prepare(sql).all(...args) as unknown as Row[];
	return rows.map(toRecord);
}

/** Where records keep the documents they cite: link table and the column naming the record. */
const CITATIONS = {
	verification_evidence: 'verification_id',
	training_log_evidence: 'log_id',
	submission_documents: 'submission_id'
} as const;

export interface CitedDocument {
	id: string;
	name: string;
}

/** The documents one record cites, by displayed name. */
export function citedDocuments(db: DatabaseSync, table: keyof typeof CITATIONS, recordId: string): CitedDocument[] {
	const sql = `${SELECT} JOIN ${table} l ON l.document_id = d.id WHERE l.${CITATIONS[table]} = ?`;
	const rows = db.prepare(sql).all(recordId) as unknown as Row[];
	return rows
		.map((r) => ({ id: r.id, name: toRecord(r).name }))
		.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

/** The document that replaced this one, if any. */
export function replacementOf(db: DatabaseSync, id: string): DocumentRecord | undefined {
	const row = db.prepare(`${SELECT} WHERE d.replaces_id = ?`).get(id) as Row | undefined;
	return row && toRecord(row);
}

/** A typed name ready to store, or null when it was left blank. */
export function checkName(input: string): string | null {
	const parsed = parseName(input);
	if ('problem' in parsed) throw new DocumentError(parsed.problem);
	return parsed.name;
}

/** What will be stored for a file; throws the problem with it. */
export function checkDocument(db: DatabaseSync, input: SaveInput) {
	if (input.bytes.length === 0) throw new DocumentError('The file is empty.');
	if (input.bytes.length > MAX_DOCUMENT_BYTES) throw new DocumentError('Files can be at most 25 MB.');
	const mediaType = detectMediaType(input.bytes);
	if (!mediaType) throw new DocumentError('Upload a JPEG, PNG, WebP, HEIC or PDF file.');
	if (!isDocumentType(input.docType)) throw new DocumentError('Choose a document type.');
	const note = input.note.trim();
	if (note.length > MAX_NOTE_LENGTH) throw new DocumentError(`Notes can be at most ${MAX_NOTE_LENGTH} characters.`);
	let name = input.name === undefined ? null : checkName(input.name);
	if (input.replacesId !== undefined) {
		const old = getDocument(db, input.replacesId);
		if (!old) throw new DocumentError('The document being replaced was not found.');
		if (old.status === 'superseded') throw new DocumentError('That document has already been replaced.');
		if (input.name === undefined) name = old.givenName;
	}
	if (input.personId !== undefined && !db.prepare('SELECT 1 FROM people WHERE id = ?').get(input.personId)) {
		throw new DocumentError('Person not found.');
	}
	return { mediaType, note, name, docType: input.docType };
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
	const { mediaType, note, name, docType } = checkDocument(db, input);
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
			`INSERT INTO documents (id, storage_id, doc_type, original_name, media_type, size_bytes, sha256, note, uploaded_at, uploaded_by, replaces_id, person_id, name)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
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
			input.personId ?? null,
			name
		);
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		rmSync(final, { force: true });
		throw err;
	}
	return getDocument(db, id)!;
}

/** Gives a document another name, or its default when blank. The file and its original name stay as they were. */
export function renameDocument(db: DatabaseSync, id: string, input: string, user: string, now: Date): DocumentRecord {
	const name = checkName(input);
	db.exec('BEGIN IMMEDIATE');
	try {
		const doc = getDocument(db, id);
		if (!doc) throw new DocumentError('Document not found.');
		if (doc.givenName !== name) {
			db.prepare('UPDATE documents SET name = ? WHERE id = ?').run(name, id);
			db.prepare('INSERT INTO document_renames (document_id, from_name, to_name, renamed_at, renamed_by) VALUES (?, ?, ?, ?, ?)').run(
				id,
				doc.givenName,
				name,
				now.toISOString(),
				user
			);
		}
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
	return getDocument(db, id)!;
}

export interface Rename {
	id: number;
	/** Null where the default name was shown. */
	from: string | null;
	to: string | null;
	renamedAt: string;
	renamedBy: string;
}

/** Every change of a document's name, newest first. */
export const renamesOf = (db: DatabaseSync, id: string) =>
	db
		.prepare(
			`SELECT id, from_name AS "from", to_name AS "to", renamed_at AS renamedAt, renamed_by AS renamedBy
			 FROM document_renames WHERE document_id = ? ORDER BY id DESC`
		)
		.all(id) as unknown as Rename[];

const CHUNK_BYTES = 64 * 1024;

/**
 * A stored file, ready to send. It is opened once and read through before this returns: the storage id, that it is a regular
 * file, and its checksum. What is sent then comes from that same open file, a piece at a time as the reader asks for it, so
 * memory does not grow with the file or with a slow connection. The pieces are summed again on the way out and the last one
 * is held back until they match, so a file changed in the meantime arrives cut short and never as if it were whole.
 *
 * The body must be read to its end or cancelled, which closes the file.
 */
export async function openDocumentFile(
	docsDir: string,
	doc: Pick<DocumentRecord, 'storageId' | 'sha256' | 'sizeBytes'>,
	signal?: AbortSignal
): Promise<{ size: number; body: ReadableStream<Uint8Array<ArrayBuffer>> }> {
	if (!STORAGE_ID.test(doc.storageId)) throw new Error('Invalid storage id.');
	const file = path.join(docsDir, doc.storageId);
	if (!(await lstat(file)).isFile()) throw new Error('Stored file is not a regular file.');
	// Windows has no O_NOFOLLOW; there the check above has to do.
	const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
	const size = doc.sizeBytes;
	try {
		const stat = await handle.stat();
		if (!stat.isFile()) throw new Error('Stored file is not a regular file.');
		const hash = createHash('sha256');
		const buffer = Buffer.allocUnsafeSlow(CHUNK_BYTES);
		let read = 0;
		while (stat.size === size && read < size) {
			signal?.throwIfAborted();
			const { bytesRead } = await handle.read(buffer, 0, Math.min(CHUNK_BYTES, size - read), read);
			if (bytesRead === 0) break;
			hash.update(buffer.subarray(0, bytesRead));
			read += bytesRead;
		}
		if (stat.size !== size || hash.digest('hex') !== doc.sha256) throw new Error('Stored file failed its checksum.');
	} catch (err) {
		await handle.close();
		throw err;
	}

	const sent = createHash('sha256');
	let position = 0;
	let cancelled = false;
	const body = new ReadableStream<Uint8Array<ArrayBuffer>>(
		{
			async pull(controller) {
				try {
					// New each time: the piece before may still be waiting for a slow connection.
					const chunk = new Uint8Array(Math.min(CHUNK_BYTES, size - position));
					const { bytesRead } = await handle.read(chunk, 0, chunk.length, position);
					if (cancelled) return;
					if (bytesRead === 0) throw new Error('Stored file changed while it was being sent.');
					const piece = chunk.subarray(0, bytesRead);
					sent.update(piece);
					position += bytesRead;
					if (position === size && sent.digest('hex') !== doc.sha256) throw new Error('Stored file changed while it was being sent.');
					controller.enqueue(piece);
					if (position < size) return;
					await handle.close();
					controller.close();
				} catch (err) {
					// Closing twice does no harm.
					await handle.close();
					if (!cancelled) controller.error(err);
				}
			},
			async cancel() {
				cancelled = true;
				await handle.close();
			}
		},
		// Nothing is read before it is asked for.
		{ highWaterMark: 0 }
	);
	return { size, body };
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

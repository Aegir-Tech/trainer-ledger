import type { DatabaseSync } from 'node:sqlite';
import { DocumentError, MAX_DOCUMENT_BYTES, saveDocument } from './store.ts';

/**
 * Saves every file chosen in a multi-file (or camera) input and returns the new document ids.
 * Sizes are checked before any file is written, so a rejected batch stores nothing.
 */
export async function saveUploads(
	db: DatabaseSync,
	docsDir: string,
	form: FormData,
	field: string,
	meta: { docType: string; note: string; uploader: string; candidateId?: string },
	now: Date
): Promise<string[]> {
	const files = form.getAll(field).filter((f): f is File => f instanceof File && f.size > 0);
	for (const f of files) if (f.size > MAX_DOCUMENT_BYTES) throw new DocumentError(`${f.name} is over 25 MB.`);
	const ids: string[] = [];
	for (const f of files) {
		const doc = saveDocument(db, docsDir, { ...meta, bytes: new Uint8Array(await f.arrayBuffer()), originalName: f.name || 'photo.jpg' }, now);
		ids.push(doc.id);
	}
	return ids;
}

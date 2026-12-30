import type { DatabaseSync } from 'node:sqlite';
import { DocumentError, MAX_DOCUMENT_BYTES, checkName, getDocument, saveDocument } from './store.ts';

/**
 * Saves every file chosen in a multi-file (or camera) input and returns the new document ids.
 * Names come from `<field>Name`, one per file in the same order; without scripts there are none.
 * Names and sizes are checked before any file is written, so a rejected batch stores nothing.
 */
export async function saveUploads(
	db: DatabaseSync,
	docsDir: string,
	form: FormData,
	field: string,
	meta: { docType: string; note: string; uploader: string; personId?: string },
	now: Date
): Promise<string[]> {
	const names = form.getAll(`${field}Name`).map(String);
	const files = form
		.getAll(field)
		.map((file, i) => ({ file, name: names[i] ?? '' }))
		.filter((f): f is { file: File; name: string } => f.file instanceof File && f.file.size > 0);
	for (const { name } of files) checkName(name);
	for (const { file: f } of files) if (f.size > MAX_DOCUMENT_BYTES) throw new DocumentError(`${f.name} is over 25 MB.`);
	const ids: string[] = [];
	for (const { file: f, name } of files) {
		const doc = saveDocument(db, docsDir, { ...meta, bytes: new Uint8Array(await f.arrayBuffer()), originalName: f.name || 'photo.jpg', name }, now);
		ids.push(doc.id);
	}
	return ids;
}

/** The general "add documents to a person" form: type, note and one or more files. */
export async function uploadForPerson(
	db: DatabaseSync,
	docsDir: string,
	form: FormData,
	personId: string,
	uploader: string,
	now: Date
): Promise<{ uploaded: string } | { uploadError: string }> {
	const docType = String(form.get('docType') ?? '');
	const note = String(form.get('note') ?? '');
	try {
		const ids = await saveUploads(db, docsDir, form, 'files', { docType, note, uploader, personId }, now);
		if (ids.length === 0) return { uploadError: 'Choose a file or take a photo.' };
		return { uploaded: ids.map((id) => getDocument(db, id)!.name).join(', ') };
	} catch (err) {
		if (err instanceof DocumentError) return { uploadError: err.message };
		throw err;
	}
}

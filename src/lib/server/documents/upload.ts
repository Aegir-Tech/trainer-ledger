import type { DatabaseSync } from 'node:sqlite';
import { DocumentError, MAX_DOCUMENT_BYTES, checkDocument, checkName, getDocument, saveDocument, type SaveInput } from './store.ts';

export interface UploadMeta {
	docType: string;
	note: string;
	uploader: string;
	personId?: string;
}

/**
 * Reads and checks every file chosen in a multi-file (or camera) input, without storing any.
 * Names come from `<field>Name`, one per file in the same order; without scripts there are none.
 */
export async function readUploads(db: DatabaseSync, form: FormData, field: string, meta: UploadMeta): Promise<SaveInput[]> {
	const names = form.getAll(`${field}Name`).map(String);
	const files = form
		.getAll(field)
		.map((file, i) => ({ file, name: names[i] ?? '' }))
		.filter((f): f is { file: File; name: string } => f.file instanceof File && f.file.size > 0);
	for (const { name } of files) checkName(name);
	for (const { file: f } of files) if (f.size > MAX_DOCUMENT_BYTES) throw new DocumentError(`${f.name} is over 25 MB.`);
	const inputs: SaveInput[] = [];
	for (const { file: f, name } of files) {
		const input = { ...meta, bytes: new Uint8Array(await f.arrayBuffer()), originalName: f.name || 'photo.jpg', name };
		checkDocument(db, input);
		inputs.push(input);
	}
	return inputs;
}

/** Stores files read by `readUploads` and returns the new document ids. */
export const storeUploads = (db: DatabaseSync, docsDir: string, files: SaveInput[], now: Date) => files.map((f) => saveDocument(db, docsDir, f, now).id);

/** Saves every chosen file. All are checked before any is written, so a rejected batch stores nothing. */
export const saveUploads = async (db: DatabaseSync, docsDir: string, form: FormData, field: string, meta: UploadMeta, now: Date) =>
	storeUploads(db, docsDir, await readUploads(db, form, field, meta), now);

/** The general "add documents to a person" form: type, note and one or more files. What was entered comes back when it is rejected. */
export async function uploadForPerson(
	db: DatabaseSync,
	docsDir: string,
	form: FormData,
	personId: string,
	uploader: string,
	now: Date
): Promise<{ uploaded: string } | { uploadError: string; upload: { docType: string; note: string } }> {
	const docType = String(form.get('docType') ?? '');
	const note = String(form.get('note') ?? '');
	try {
		const ids = await saveUploads(db, docsDir, form, 'files', { docType, note, uploader, personId }, now);
		if (ids.length === 0) return { uploadError: 'Choose a file or take a photo.', upload: { docType, note } };
		return { uploaded: ids.map((id) => getDocument(db, id)!.name).join(', ') };
	} catch (err) {
		if (err instanceof DocumentError) return { uploadError: err.message, upload: { docType, note } };
		throw err;
	}
}

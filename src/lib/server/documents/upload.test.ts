import { afterEach, describe, expect, it } from 'vitest';
import { createPerson } from '../people/people.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { world } from '../testing/world.ts';
import { DocumentError, getDocument, listDocuments } from './store.ts';
import { saveUploads, uploadForPerson } from './upload.ts';

const jpeg = new Uint8Array(SAMPLE.jpeg);
const cleanups: (() => void)[] = [];
afterEach(() => cleanups.splice(0).forEach((c) => c()));

function setup() {
	const t = tempDir();
	cleanups.push(t.cleanup);
	return { db: world().db, dir: t.dir };
}

describe('saveUploads', () => {
	it('saves every non-empty file under one type and returns their ids', async () => {
		const { db, dir } = setup();
		const form = new FormData();
		form.append('files', new File([jpeg], 'front.jpg'));
		form.append('files', new File([jpeg], 'back.jpg'));
		form.append('files', new File([], ''));
		const ids = await saveUploads(db, dir, form, 'files', { docType: 'tracking_sheet', note: '', uploader: 'pat' }, new Date());
		expect(ids).toHaveLength(2);
		expect(listDocuments(db).map((d) => [d.originalName, d.docType]).sort()).toEqual([
			['back.jpg', 'tracking_sheet'],
			['front.jpg', 'tracking_sheet']
		]);
	});

	it('gives each file the name typed for it, and tells unnamed camera photos apart', async () => {
		const { db, dir } = setup();
		const form = new FormData();
		for (const [file, name] of [[new File([jpeg], 'image.jpg'), 'Front'], [new File([], 'empty.jpg'), 'Skipped'], [new File([jpeg], 'image.jpg'), ' '], [new File([jpeg], 'image.jpg'), 'Back']] as const) {
			form.append('files', file);
			form.append('filesName', name);
		}
		const ids = await saveUploads(db, dir, form, 'files', { docType: 'logbook', note: '', uploader: 'pat' }, new Date());
		const names = ids.map((id) => getDocument(db, id)!.name);
		expect(names).toEqual(['Front', expect.stringMatching(/^Logbook evidence, .* \(2 of 3\)$/), 'Back']);
	});

	it('stores nothing when one of the names is not valid', async () => {
		const { db, dir } = setup();
		const form = new FormData();
		for (const name of ['Front', 'x'.repeat(121)]) {
			form.append('files', new File([jpeg], 'image.jpg'));
			form.append('filesName', name);
		}
		await expect(saveUploads(db, dir, form, 'files', { docType: 'other', note: '', uploader: 'pat' }, new Date())).rejects.toThrow(/120/);
		expect(listDocuments(db)).toEqual([]);
	});

	it('returns nothing when no file was chosen', async () => {
		const { db, dir } = setup();
		expect(await saveUploads(db, dir, new FormData(), 'files', { docType: 'other', note: '', uploader: 'pat' }, new Date())).toEqual([]);
	});

	it('rejects oversized files before reading them', async () => {
		const { db, dir } = setup();
		const form = new FormData();
		form.append('files', new File([new Uint8Array(25 * 1024 * 1024 + 1)], 'big.jpg'));
		await expect(saveUploads(db, dir, form, 'files', { docType: 'other', note: '', uploader: 'pat' }, new Date())).rejects.toThrow(DocumentError);
	});
});

describe('uploadForPerson', () => {
	it('reports what was uploaded, or a message the form can show', async () => {
		const { db, dir } = setup();
		const person = createPerson(db, { fullName: 'A', email: '', phone: '', memberNumber: '', notes: '' }, new Date()).id;
		const empty = new FormData();
		empty.set('docType', 'other');
		expect(await uploadForPerson(db, dir, empty, person, 'pat', new Date())).toEqual({ uploadError: 'Choose a file or take a photo.', upload: { docType: 'other', note: '' } });
		const form = new FormData();
		form.set('docType', 'not-a-type');
		form.append('files', new File([jpeg], 'a.jpg'));
		expect(await uploadForPerson(db, dir, form, person, 'pat', new Date())).toHaveProperty('uploadError');
		form.set('docType', 'credential');
		expect(await uploadForPerson(db, dir, form, person, 'pat', new Date())).toEqual({ uploaded: 'a.jpg' });
		expect(listDocuments(db, { personId: person })).toHaveLength(1);
	});
});

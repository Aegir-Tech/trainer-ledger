import { afterEach, describe, expect, it } from 'vitest';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { world } from '../testing/world.ts';
import { DocumentError, listDocuments } from './store.ts';
import { saveUploads } from './upload.ts';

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

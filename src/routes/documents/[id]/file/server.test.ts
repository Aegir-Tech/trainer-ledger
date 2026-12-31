import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveDocument } from '#lib/server/documents/store.ts';
import { SAMPLE, tempDir } from '#lib/server/testing/fixtures.ts';
import { world } from '#lib/server/testing/world.ts';
import { GET } from './+server.ts';

const context = vi.hoisted(() => ({ db: undefined as unknown, docsDir: '' }));
vi.mock('#lib/server/context.ts', () => ({ app: () => context }));

let cleanup: () => void;
let save: (bytes: Buffer, originalName: string) => ReturnType<typeof saveDocument>;
beforeEach(() => {
	const { db } = world();
	const t = tempDir();
	cleanup = t.cleanup;
	Object.assign(context, { db, docsDir: path.join(t.dir, 'documents') });
	save = (bytes, originalName) => saveDocument(db, context.docsDir, { bytes, originalName, docType: 'other', note: '', uploader: 't' }, new Date('2026-12-29T15:00:00Z'));
});
afterEach(() => cleanup());

const get = async (id: string, query = '', signal?: AbortSignal) => {
	const url = new URL(`http://localhost/documents/${id}/file${query}`);
	return GET({ params: { id }, url, request: new Request(url, { signal }) } as unknown as Parameters<typeof GET>[0]);
};

it('sends the file with its type, exact length, name and the rules for caching and framing', async () => {
	const response = await get(save(SAMPLE.pdf, 'form.pdf').id);
	expect(response.status).toBe(200);
	expect(Object.fromEntries(response.headers)).toEqual({
		'content-type': 'application/pdf',
		'content-length': String(SAMPLE.pdf.length),
		'content-disposition': "inline; filename=\"form.pdf\"; filename*=UTF-8''form.pdf",
		'cache-control': 'private, no-store',
		'x-frame-options': 'SAMEORIGIN',
		'content-security-policy': "frame-ancestors 'self'"
	});
	expect(Buffer.from(await response.arrayBuffer()).equals(SAMPLE.pdf)).toBe(true);
});

it('sends HEIC, and anything asked for as a download, as an attachment', async () => {
	for (const response of [await get(save(SAMPLE.heic, 'a.heic').id), await get(save(SAMPLE.png, 'a.png').id, '?download')]) {
		expect(response.headers.get('content-disposition')).toMatch(/^attachment;/);
		await response.body!.cancel();
	}
});

it('refuses an unknown or damaged document, and gives up quietly when the request has gone', async () => {
	await expect(get('00000000-0000-4000-8000-000000000000')).rejects.toMatchObject({ status: 404 });
	const doc = save(SAMPLE.png, 'a.png');
	expect((await get(doc.id, '', AbortSignal.abort())).status).toBe(499);
	writeFileSync(path.join(context.docsDir, doc.storageId), Buffer.alloc(SAMPLE.png.length));
	await expect(get(doc.id)).rejects.toThrow(/checksum/);
});

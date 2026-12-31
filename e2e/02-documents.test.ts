import { expect, test } from '@playwright/test';
import { pdf, png, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

test('documents and their files need sign-in', async ({ page, request }) => {
	await page.goto('/documents');
	await expect(page).toHaveURL(/\/login$/);
	const res = await request.get('/documents/00000000-0000-4000-8000-000000000000/file', { maxRedirects: 0 });
	expect(res.status()).toBe(303);
});

test('upload an image larger than the default body limit, see it listed, download the original', async ({ page }) => {
	await signIn(page);
	await page.getByRole('navigation').getByRole('link', { name: 'Documents' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Documents');
	await expect(page.getByText('No documents yet')).toBeVisible();

	const bytes = png(700 * 1024);
	await page.getByLabel('Document type').selectOption('credential');
	await page.getByLabel('File').setInputFiles({ name: 'c-card.png', mimeType: 'image/png', buffer: bytes });
	await page.getByLabel('Note').fill('Front of card');
	await page.getByRole('button', { name: 'Upload' }).click();

	await expect(page.getByRole('status')).toContainText('Uploaded c-card.png');
	const row = page.getByRole('row', { name: /c-card\.png/ });
	await expect(row).toContainText('Certification or credential');
	await expect(row).toContainText('Not used as proof yet');

	await row.getByRole('link', { name: 'c-card.png' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('c-card.png');
	await expect(page.getByText('Front of card')).toBeVisible();
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download original' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toBe('c-card.png');
	const saved = await file.path();
	const { readFileSync } = await import('node:fs');
	expect(readFileSync(saved).equals(bytes)).toBe(true);
});

test('an SVG renamed to .png is refused', async ({ page }) => {
	await signIn(page);
	await page.goto('/documents');
	await page.getByLabel('Document type').selectOption('other');
	await page.getByLabel('File').setInputFiles({
		name: 'evil.png',
		mimeType: 'image/png',
		buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')
	});
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('alert')).toContainText('Upload a JPEG, PNG, WebP, HEIC or PDF file');
	await expect(page.getByRole('row', { name: /evil\.png/ })).toHaveCount(0);
});

test('replace a document keeps the old one, linked and marked replaced', async ({ page }) => {
	await signIn(page);
	await page.goto('/documents');
	await page.getByRole('link', { name: 'c-card.png' }).click();
	await page.getByLabel('Replacement file').setInputFiles({ name: 'c-card-v2.pdf', mimeType: 'application/pdf', buffer: pdf });
	await page.getByRole('button', { name: 'Replace', exact: true }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('c-card-v2.pdf');
	await page.getByRole('link', { name: 'c-card.png' }).click();
	await expect(page.getByText('Replaced')).toBeVisible();
	await expect(page.getByRole('link', { name: 'c-card-v2.pdf' })).toBeVisible();

	await page.goto('/documents');
	await expect(page.getByRole('row', { name: /c-card-v2\.pdf/ })).toBeVisible();
	await expect(page.getByRole('row', { name: /c-card\.png/ })).toHaveCount(0);
});

test('an unknown document is a 404', async ({ page }) => {
	await signIn(page);
	const res = await page.goto('/documents/00000000-0000-4000-8000-000000000000');
	expect(res?.status()).toBe(404);
});

test('only the document file may be framed, and only by this site', async ({ page }) => {
	await signIn(page);
	await page.goto('/documents');
	const href = await page.getByRole('link', { name: 'c-card-v2.pdf' }).getAttribute('href');
	const file = await page.request.get(`${href}/file`);
	expect(file.headers()['x-frame-options']).toBe('SAMEORIGIN');
	expect(file.headers()['content-disposition']).toMatch(/^inline;/);
	expect(file.headers()['cache-control']).toBe('private, no-store');
	expect(file.headers()['content-length']).toBe(String(pdf.length));
	expect(file.headers()['transfer-encoding']).toBeUndefined();
	expect((await file.body()).equals(pdf)).toBe(true);
	const head = await page.request.head(`${href}/file`);
	expect([head.status(), head.headers()['content-length']]).toEqual([200, String(pdf.length)]);
	const pageRes = await page.request.get('/documents');
	expect(pageRes.headers()['x-frame-options']).toBe('DENY');
	await page.goto(href!);
	await expect(page.frameLocator('iframe')).toBeDefined();
	await expect(page.locator('iframe')).toHaveAttribute('title', 'Preview of c-card-v2.pdf');
});

import { expect, test, type Page } from '@playwright/test';
import { pdf, png, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

/** A photo as a phone sends it: every one has the same name. This one has pixels, so its preview loads. */
const photo = {
	name: 'image.png',
	mimeType: 'image/png',
	buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
};
const long = 'W'.repeat(120);

/** Opens the newest course of Alex Diver and returns its path. More than one person here has that name, so the person is opened from the course. */
async function openCourse(page: Page) {
	await page.goto('/courses');
	await page.getByRole('link', { name: 'Alex Diver' }).first().click();
	await expect(page.getByRole('heading', { level: 2, name: 'Prerequisites' })).toBeVisible();
	return new URL(page.url()).pathname;
}

async function openPerson(page: Page) {
	const course = await openCourse(page);
	await page.getByRole('link', { name: "Alex Diver's details and courses" }).click();
	await expect(page).toHaveURL(/\/people\//);
	return course;
}

const downloaded = async (page: Page) => {
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download original' }).click();
	return (await download).suggestedFilename();
};

test('one photo can be named as it is uploaded', async ({ page }) => {
	await signIn(page);
	await page.goto('/documents');
	await page.getByLabel('Document type').selectOption('credential');
	await page.getByLabel('File').setInputFiles(photo);
	await page.getByLabel('Name (optional)').fill(' Rescue card: front ');
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toHaveText('Uploaded Rescue card: front.');
	await page.getByRole('link', { name: 'Rescue card: front' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rescue card: front');
	await expect(page.getByText('image.png', { exact: true })).toBeVisible();
	expect(await downloaded(page)).toBe('Rescue card- front.png');
});

test('a photo left unnamed is listed by type and time, not as "image"', async ({ page }) => {
	await signIn(page);
	await page.goto('/documents');
	await page.getByLabel('Document type').selectOption('credential');
	await page.getByLabel('File').setInputFiles(photo);
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toHaveText(/^Uploaded Certification or credential, \d{4}-\d\d-\d\d \d\d:\d\d:\d\d\.$/);
	await expect(page.getByRole('link', { name: 'image.png' })).toHaveCount(0);
});

test('each of several photos can be named, with a preview to tell them apart', async ({ page }) => {
	await signIn(page);
	await openPerson(page);
	await page.getByLabel('Document type').selectOption('logbook');
	const files = page.getByLabel('Photos or files');
	await files.setInputFiles([photo, photo, photo]);
	const names = page.getByRole('textbox', { name: /^Name \d: image\.png$/ });
	await expect(names).toHaveCount(3);
	await expect(page.locator('img[src^="blob:"]')).toHaveCount(3);
	await names.nth(0).fill('Dive 1');
	await names.nth(2).fill('Dive 3');
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toHaveText(/^Uploaded Dive 1, Logbook evidence, .* \(2 of 3\), Dive 3\.$/);
	for (const name of ['Dive 1', /^Logbook evidence, .*\(2 of 3\)$/, 'Dive 3']) await expect(page.getByRole('link', { name })).toBeVisible();

	// Another choice starts with empty names, so none lands on the wrong photo.
	await files.setInputFiles([photo, photo]);
	await names.nth(1).fill('Wrong');
	await files.setInputFiles([photo, { name: 'form.pdf', mimeType: 'application/pdf', buffer: pdf }]);
	await expect(page.getByLabel('Name 2: form.pdf')).toHaveValue('');
	await files.setInputFiles([]);
	await expect(page.getByLabel(/^Name \d/)).toHaveCount(0);
});

test('photos added while verifying a requirement can be named, and the name shows as evidence', async ({ page }) => {
	await signIn(page);
	const course = await openCourse(page);
	await page.goto(`${course}/verify/paper.medical`);
	await expect(page.getByRole('checkbox', { name: /^Dive 1/ })).toBeVisible();
	await page.getByLabel('Files').setInputFiles([photo, photo]);
	await page.getByLabel('Name 1: image.png').fill('Medical page 1');
	await page.getByLabel('Name 2: image.png').fill('x');
	// The browser stops typing at 120 characters; the server must refuse a longer name by itself.
	await page.getByLabel('Name 2: image.png').evaluate((el: HTMLInputElement) => {
		el.removeAttribute('maxlength');
		el.value = 'x'.repeat(121);
	});
	await page.getByRole('radio', { name: 'Received', exact: true }).check();
	const reason = page.getByLabel('Reason for changing a verified record');
	if (await reason.count()) await reason.fill('New photos');
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page.getByRole('alert')).toHaveText('Names can be at most 120 characters.');
	await expect(page.getByRole('checkbox', { name: /^Medical page 1/ })).toHaveCount(0);

	await page.getByLabel('Files').setInputFiles([photo, photo]);
	await page.getByLabel('Name 1: image.png').fill('Medical page 1');
	await page.getByLabel('Name 2: image.png').fill('Medical page 2');
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page).toHaveURL(new RegExp(`${course}\\?saved=.*#`));
	await page.goto(`${course}/verify/paper.medical`);
	const history = page.locator('section', { has: page.getByRole('heading', { name: 'History' }) });
	await expect(history.getByRole('link', { name: 'Medical page 1' })).toBeVisible();
	await expect(page.getByRole('checkbox', { name: /^Medical page 2/ })).toBeVisible();
});

test('an existing document can be renamed, and the change is recorded', async ({ page }) => {
	await signIn(page);
	await page.goto('/documents');
	await page.getByRole('link', { name: 'Medical page 1' }).click();
	const name = page.getByLabel('Name', { exact: true });
	await expect(name).toHaveValue('Medical page 1');
	await name.fill('Medical, signed page');
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(page.getByRole('status')).toHaveText('Name saved.');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Medical, signed page');
	await expect(page.getByText('Medical page 1 → Medical, signed page')).toBeVisible();
	expect(await downloaded(page)).toBe('Medical, signed page.png');

	await name.fill('');
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^Medical clearance, .* \(1 of 2\)$/);

	await name.evaluate((el: HTMLInputElement) => {
		el.removeAttribute('maxlength');
		el.value = 'y'.repeat(121);
	});
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(page.getByRole('alert')).toHaveText('Names can be at most 120 characters.');
	await expect(name).toHaveValue('y'.repeat(121));
});

test('a replacement keeps the name unless another is typed', async ({ page }) => {
	await signIn(page);
	await page.goto('/documents');
	await page.getByRole('link', { name: 'Rescue card: front' }).click();
	await page.getByLabel('Replacement file').setInputFiles({ name: 'image.pdf', mimeType: 'application/pdf', buffer: pdf });
	await page.getByRole('button', { name: 'Replace', exact: true }).click();
	await expect(page.getByText('Replaces', { exact: true })).toBeVisible();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rescue card: front');
	expect(await downloaded(page)).toBe('Rescue card- front.pdf');
	await page.getByLabel('Replacement file').setInputFiles(photo);
	await page.getByLabel('Name for the new version (optional)').fill('Rescue card 2027');
	await page.getByRole('button', { name: 'Replace', exact: true }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Rescue card 2027');
});

test('without scripts, photos upload and can be renamed afterwards', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await signIn(page);
	await openPerson(page);
	await page.getByLabel('Document type').selectOption('tracking_sheet');
	await page.getByLabel('Photos or files').setInputFiles([photo, { ...photo, buffer: png(1) }]);
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toContainText('(2 of 2)');
	await page.getByRole('link', { name: /^Official tracking sheet, .*\(2 of 2\)$/ }).click();
	await page.getByLabel('Name', { exact: true }).fill('Sheet back');
	await page.getByRole('button', { name: 'Save name' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sheet back');
	await context.close();
});

test('the longest name does not make any page scroll sideways on a phone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	const course = await openPerson(page);
	const person = new URL(page.url()).pathname;
	await page.getByLabel('Document type').selectOption('medical_clearance');
	await page.getByLabel('Photos or files').setInputFiles({ ...photo, name: `${long}.png` });
	const field = page.getByLabel(/^Name 1/);
	await field.fill(long);
	const width = () => page.evaluate(() => document.documentElement.scrollWidth);
	expect(await width()).toBeLessThanOrEqual(390);
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toContainText(long);
	expect(await width()).toBeLessThanOrEqual(390);
	const paper = (await page.getByRole('link', { name: long }).getAttribute('href'))!;

	// Cite it, so it also shows in a requirement's history.
	await page.goto(`${course}/verify/paper.medical`);
	await page.getByRole('checkbox', { name: long }).check();
	await page.getByRole('radio', { name: 'Received', exact: true }).check();
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page).toHaveURL(new RegExp(`${course}\\?saved=.*#`));
	for (const path of ['/documents', paper, person, course, `${course}/verify/paper.medical`]) {
		await page.goto(path);
		await expect(page.getByText(long).first(), path).toBeVisible();
		expect(await width(), path).toBeLessThanOrEqual(390);
	}
});

import { expect, test, type Page } from '@playwright/test';
import { dayOffset, png, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const photo = (name: string, size = 1) => ({ name, mimeType: 'image/png', buffer: png(size) });
const AGE = 'Age 18 or older';
const DIVES = 'At least 40 logged dives';
const row = (page: Page, label: string) => page.getByRole('row').filter({ has: page.getByText(label, { exact: true }) });
const method = (page: Page) => page.getByLabel('How it was verified');
const save = (page: Page) => page.getByRole('button', { name: 'Save record' }).click();

async function openCourse(page: Page) {
	await page.goto('/courses');
	await page.getByRole('link', { name: 'Riley Proof' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Riley Proof');
	return new URL(page.url()).pathname;
}
const fileRow = async (page: Page, name: string) => {
	await page.goto('/documents');
	return page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
};

test('uploading proof verifies a requirement in one step, and the file says what it proves', async ({ page }) => {
	await signIn(page);
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill('Riley Proof');
	await page.getByLabel('First course').selectOption('dmc');
	await page.getByRole('button', { name: 'Add person' }).click();

	await page.getByRole('link', { name: `Record ${AGE}` }).click();
	await expect(page.getByRole('radio', { name: 'Verified', exact: true })).toBeChecked();
	await expect(method(page)).toHaveValue('');
	await page.getByLabel('Files').setInputFiles(photo('passport.png'));
	await expect(method(page)).toHaveValue('reviewed_original');
	await save(page);
	await expect(row(page, AGE)).toContainText('Met');

	const listed = await fileRow(page, 'passport.png');
	await expect(listed.getByTestId('proof')).toContainText('Verified');
	await listed.getByRole('link', { name: 'passport.png' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('passport.png');
	await expect(page.getByTestId('proof')).toContainText('Proof of');
	await page.getByTestId('proof').getByRole('link', { name: AGE }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(AGE);
	await expect(page.getByText('Reviewed the original document', { exact: true }).last()).toBeVisible();
	// The proof already accepted stays attached when the record is changed.
	await expect(page.getByRole('checkbox', { name: /^passport\.png/ })).toBeChecked();
});

test('the method follows the proof until another is chosen', async ({ page }) => {
	await signIn(page);
	await page.goto(`${await openCourse(page)}/verify/dmc.dives`);
	const files = page.getByLabel('Files');
	await files.setInputFiles(photo('log.png'));
	await expect(method(page)).toHaveValue('reviewed_original');
	await files.setInputFiles([]);
	await expect(method(page)).toHaveValue('');
	await method(page).selectOption('paper_signoff');
	await files.setInputFiles(photo('log.png'));
	await expect(method(page)).toHaveValue('paper_signoff');
	await files.setInputFiles([]);
	await expect(method(page)).toHaveValue('paper_signoff');
});

test('a missing value is named beside its field, the files stay chosen and none is stored twice', async ({ page }) => {
	await signIn(page);
	await page.goto(`${await openCourse(page)}/verify/dmc.dives`);
	await page.getByLabel('Files').setInputFiles(photo('logbook.png', 2));
	await page.getByLabel('Name 1: logbook.png').fill('Logbook page');
	await save(page);
	const number = page.getByLabel('Verified number of dives');
	await expect(page.getByRole('alert')).toHaveText('Enter the verified number of dives.');
	await expect(number).toBeFocused();
	await expect(number).toHaveAccessibleDescription('Enter the verified number of dives.');
	await expect(page.getByLabel('Name 1: logbook.png')).toHaveValue('Logbook page');
	await expect(page.getByText('Choose the photos or scans again')).toHaveCount(0);
	await number.fill('39');
	await save(page);
	await expect(row(page, DIVES)).toContainText('Not met');
	await expect(await fileRow(page, 'Logbook page')).toHaveCount(1);
	await expect(await fileRow(page, 'logbook.png')).toHaveCount(0);
});

test('a file no record uses says so, and one on a record needing correction shows that', async ({ page }) => {
	await signIn(page);
	const course = await openCourse(page);
	await page.getByLabel('Document type').selectOption('medical_clearance');
	await page.getByLabel('Photos or files').setInputFiles(photo('medical-form.png', 3));
	await page.getByRole('button', { name: 'Upload' }).click();
	const onPage = page.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'medical-form.png' }) });
	await expect(onPage.getByTestId('proof')).toHaveText('Not used as proof yet');
	await expect(row(page, 'Physician-approved medical clearance')).toContainText('Outstanding');

	await page.goto(`${course}/verify/paper.medical`);
	await page.getByRole('radio', { name: 'Needs correction' }).check();
	await page.getByRole('checkbox', { name: /^medical-form\.png/ }).check();
	await save(page);
	await expect(row(page, 'Physician-approved medical clearance')).toContainText('Needs correction');
	await page.getByRole('link', { name: "Riley Proof's details and courses" }).click();
	await expect(page).toHaveURL(/\/people\//);
	await expect(onPage.getByTestId('proof')).toContainText('Needs correction');

	// The next record starts at Verified again, without the file that was not accepted.
	await page.goto(`${course}/verify/paper.medical`);
	await expect(page.getByRole('radio', { name: 'Verified', exact: true })).toBeChecked();
	await expect(page.getByRole('checkbox', { name: /^medical-form\.png/ })).not.toBeChecked();
});

test('a requirement marked not applicable stays so until another state is chosen', async ({ page }) => {
	await signIn(page);
	const course = await openCourse(page);
	await page.goto(`${course}/verify/paper.member_agreement`);
	await page.getByRole('radio', { name: 'Not applicable' }).check();
	await save(page);
	await expect(page.getByRole('alert')).toHaveText('Explain in the notes why it does not apply.');
	await page.getByLabel('Notes').fill('Not a member program');
	await save(page);
	await expect(page).toHaveURL(new RegExp(`${course}\\?saved=.*#`));
	await page.goto(`${course}/verify/paper.member_agreement`);
	await expect(page.getByRole('radio', { name: 'Not applicable' })).toBeChecked();
	await expect(method(page)).toBeHidden();
});

test('without scripts, proof verifies in one step and a rejected form stores nothing', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	await signIn(page);
	const course = await openCourse(page);
	await page.goto(`${course}/verify/dmc.rescue`);
	await page.getByLabel('Files').setInputFiles(photo('rescue.png', 4));
	await save(page);
	await expect(row(page, 'Rescue Diver or equivalent')).toContainText('Met');
	await expect((await fileRow(page, 'rescue.png')).getByTestId('proof')).toContainText('Verified');

	await page.goto(`${course}/verify/dmc.first_aid`);
	await page.getByLabel('Files').setInputFiles(photo('first-aid.png', 5));
	await save(page);
	await expect(page.getByRole('alert')).toHaveText('Enter the expiration date from the credential.');
	await expect(page.getByText('No file was stored. Choose the photos or scans again.')).toBeVisible();
	// Without its file, the record has no method of its own.
	await expect(method(page)).toHaveValue('');
	await expect(await fileRow(page, 'first-aid.png')).toHaveCount(0);

	// Fields that a choice would reveal are all there from the start.
	await page.goto(`${course}/verify/dmc.first_aid`);
	await method(page).selectOption('external_record');
	await page.getByLabel('Conducted by').fill('Jordan Smith');
	await page.getByLabel('Their member number').fill('SDI 777');
	await page.getByLabel('Expiration date').fill(dayOffset(300));
	await page.getByLabel('Files').setInputFiles(photo('first-aid.png', 5));
	await save(page);
	await expect(page).toHaveURL(new RegExp(`${course}\\?saved=.*#`));
	await expect(await fileRow(page, 'first-aid.png')).toHaveCount(1);
	await page.goto(`${course}/verify/paper.member_agreement`);
	await expect(method(page)).toBeVisible();
	await context.close();
});

test('pages with statuses do not scroll sideways on a phone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	const course = await openCourse(page);
	await page.goto('/documents');
	const paper = (await page.getByRole('link', { name: 'passport.png' }).getAttribute('href'))!;
	for (const path of ['/documents', paper, course, `${course}/verify/dmc.age`]) {
		await page.goto(path);
		await expect(page.getByText('passport.png').first(), path).toBeVisible();
		expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
	}
});

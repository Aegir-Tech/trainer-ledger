import { expect, test, type Page } from '@playwright/test';
import { dayOffset, pdf, png, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const openSam = async (page: Page) => {
	await page.goto('/candidates');
	await page.getByRole('link', { name: 'Sam Incoming' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sam Incoming');
};
const row = (page: Page, label: string) => page.getByRole('row').filter({ has: page.getByText(label, { exact: true }) });
const closureItem = (page: Page, label: string) => page.getByTestId('closure').getByRole('listitem').filter({ hasText: label });

test('create an incoming IEC candidate', async ({ page }) => {
	await signIn(page);
	await page.goto('/candidates/new');
	await page.getByLabel('Full name').fill('Sam Incoming');
	await page.getByLabel('Track').selectOption('iec');
	await page.getByRole('button', { name: 'Create candidate' }).click();
	await expect(page.getByText('Incoming IEC (IDC elsewhere) · Preparing')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Incoming IEC' })).toBeVisible();
	await expect(closureItem(page, 'IDC completion verified')).toContainText('Not received');
	await expect(page.getByLabel('Bring list message')).toHaveValue(/Instructor Evaluation Course/);
});

test('IDC proof needs who conducted it and a photo of the tracking sheet, taken on the verify page', async ({ page }) => {
	await signIn(page);
	await openSam(page);
	await page.getByRole('link', { name: 'Record IDC completed with another instructor trainer' }).click();
	await expect(page.getByTestId('verifier')).toHaveText('Verified by Pat Trainer (SDI 12345)');
	await expect(page.getByLabel('How it was verified')).toHaveValue('external_record');
	await expect(page.getByLabel('Document type')).toHaveValue('tracking_sheet');
	await page.getByLabel('Verified', { exact: true }).check();
	await page.getByLabel('IDC completion date').fill(dayOffset(-20));
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page.getByRole('alert')).toContainText('Enter who conducted it');

	await page.getByLabel('Conducted by').fill('Jordan Smith');
	await page.getByLabel('Their member number').fill('SDI 777');
	await page.getByLabel('IDC completion date').fill(dayOffset(-20));
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page.getByRole('alert')).toContainText('Attach the document');

	await page.getByLabel('Conducted by').fill('Jordan Smith');
	await page.getByLabel('Their member number').fill('SDI 777');
	await page.getByLabel('IDC completion date').fill(dayOffset(-20));
	await page.getByLabel('Files').setInputFiles([
		{ name: 'sheet-front.png', mimeType: 'image/png', buffer: png() },
		{ name: 'sheet-back.png', mimeType: 'image/png', buffer: png(8) }
	]);
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sam Incoming');
	await expect(row(page, 'IDC completed with another instructor trainer')).toContainText('Met');
	await expect(closureItem(page, 'IDC completion verified')).toContainText('✓');
	await expect(page.getByRole('link', { name: 'sheet-front.png' })).toBeVisible();

	await page.getByRole('link', { name: 'Record IDC completed with another instructor trainer' }).click();
	const history = page.locator('section', { has: page.getByRole('heading', { name: 'History' }) });
	await expect(history).toContainText('Conducted by Jordan Smith (SDI 777)');
	await expect(history).toContainText('By Pat Trainer (SDI 12345)');
	await expect(history.getByRole('link', { name: 'sheet-back.png' })).toBeVisible();
});

test('the IEC outcome needs an in-progress record first; the folder opens after completion', async ({ page }) => {
	await signIn(page);
	await openSam(page);
	await expect(page.getByText('Available once the IEC is recorded as completed.')).toBeVisible();
	await page.getByLabel('IEC state').selectOption('completed');
	await page.getByRole('button', { name: 'Save IEC progress' }).click();
	await expect(page.getByRole('alert')).toContainText('in progress');

	await page.getByLabel('IEC state').selectOption('in_progress');
	await page.getByLabel('Date').first().fill(dayOffset(-1));
	await page.getByRole('button', { name: 'Save IEC progress' }).click();
	await expect(row(page, 'IDC completed with another instructor trainer')).toContainText('within the window');

	await page.getByLabel('IEC state').selectOption('completed');
	await page.getByRole('button', { name: 'Save IEC progress' }).click();
	await expect(closureItem(page, 'IEC completed')).toContainText('✓');
	await expect(closureItem(page, 'Completed record folder captured')).toContainText('Photograph the completed folder');

	await page.getByLabel('Folder photos').setInputFiles({ name: 'folder.png', mimeType: 'image/png', buffer: png(3) });
	await page.getByRole('button', { name: 'Capture folder' }).click();
	await expect(page.getByRole('status')).toContainText('Folder captured (1)');
	await expect(closureItem(page, 'Completed record folder captured')).toContainText('✓');
});

test('record the forms sent to the agency and mark them processed', async ({ page }) => {
	await signIn(page);
	await openSam(page);
	await expect(page.locator('select[name=formName]')).toHaveValue('Dive Leader Application');
	await page.getByRole('button', { name: 'Record submission' }).click();
	await expect(page.getByRole('alert')).toContainText('photo');

	await page.locator('select[name=formName]').selectOption('__other');
	await page.getByLabel('Other form name').fill('Course completion report');
	await page.getByLabel('Photos of what was sent').setInputFiles({ name: 'report.pdf', mimeType: 'application/pdf', buffer: pdf });
	await page.getByRole('button', { name: 'Record submission' }).click();
	await expect(page.getByRole('status')).toContainText('Recorded Course completion report');
	await expect(closureItem(page, 'Forms submitted to the agency')).toContainText('1 submitted');
	await expect(page.getByText('Submitted, awaiting agency processing')).toBeVisible();

	await page.getByLabel('Agency reference').fill('REF-42');
	await page.getByRole('button', { name: 'Mark Course completion report processed' }).click();
	await expect(page.getByText(/Processed .* · ref REF-42/)).toBeVisible();
	await expect(page.getByText('Processed by the agency')).toBeVisible();
	// Paperwork and prerequisites are still outstanding, so the course is not closed.
	await expect(page.getByText('Closure: Open')).toBeVisible();
});

import { expect, test, type Page } from '@playwright/test';
import { dayOffset, pdf, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const openAlex = async (page: Page) => {
	await page.goto('/courses');
	await page.getByRole('link', { name: 'Alex Diver' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alex Diver');
};
const row = (page: Page, label: string) => page.getByRole('row').filter({ has: page.getByText(label, { exact: true }) });

test('save trainer identity in settings', async ({ page }) => {
	await signIn(page);
	await page.goto('/settings');
	await page.getByLabel('Your name').fill('Pat Trainer');
	await page.getByLabel('Your member number').fill('SDI 12345');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Saved');
	await expect(page.getByText('SDI Leadership Standards (Part 4), version 0127', { exact: true })).toBeVisible();
	await expect(page.getByText('SDI Leadership Standards (Part 4), version 0127, second transcription with training requirements')).toBeVisible();
	await expect(page.getByText('Draft', { exact: true })).toHaveCount(2);
});

test('a new person needs a name', async ({ page }) => {
	await signIn(page);
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill('   ');
	await page.getByLabel('First course').selectOption('dmc');
	await page.getByRole('button', { name: 'Add person' }).click();
	await expect(page.getByRole('alert')).toContainText('Enter a name');
});

test('add a person in a DMC course and see every prerequisite outstanding', async ({ page }) => {
	await signIn(page);
	await page.getByRole('navigation').getByRole('link', { name: 'People' }).click();
	await page.getByRole('link', { name: 'New person' }).click();
	await page.getByLabel('Full name').fill('Alex Diver');
	await page.getByLabel('Email').fill('alex@example.com');
	await page.getByLabel('First course').selectOption('dmc');
	await page.getByRole('button', { name: 'Add person' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alex Diver');
	await expect(page.getByText('Divemaster (DMC) · Preparing')).toBeVisible();
	await expect(row(page, 'At least 40 logged dives')).toContainText('Outstanding');
	await expect(row(page, 'Physician-approved medical clearance')).toContainText('Not received');
	await expect(page.getByText('Draft pack, not yet reviewed')).toBeVisible();
});

test('the bring list is level-specific and marking it sent records only that', async ({ page }) => {
	await signIn(page);
	await openAlex(page);
	const message = page.getByLabel('Bring list message');
	await expect(message).toHaveValue(/^Hi Alex,/);
	await expect(message).toHaveValue(/- DM slates/);
	await expect(message).toHaveValue(/Pat Trainer$/);
	await expect(page.getByText('Not sent yet.')).toBeVisible();
	await page.getByRole('button', { name: 'Mark as sent' }).click();
	await expect(page.getByText(/^Sent .* by trainer$/)).toBeVisible();
	await expect(row(page, 'Physician-approved medical clearance')).toContainText('Outstanding');
});

test('capture a medical form and verify it with the form as evidence', async ({ page }) => {
	await signIn(page);
	await openAlex(page);
	await page.getByLabel('Document type').selectOption('medical_clearance');
	await page.getByLabel('Photos or files').setInputFiles({ name: 'medical.pdf', mimeType: 'application/pdf', buffer: pdf });
	await page.getByRole('button', { name: 'Upload' }).click();
	await expect(page.getByRole('status')).toContainText('Uploaded medical.pdf');

	await page.getByRole('link', { name: 'Record Physician-approved medical clearance' }).click();
	await expect(page.getByTestId('verifier')).toHaveText('Verified by Pat Trainer (SDI 12345)');
	await page.getByLabel('Verified', { exact: true }).check();
	await page.getByLabel('How it was verified').selectOption('reviewed_original');
	await page.getByLabel('Physician approval date').fill(dayOffset(-30));
	await page.getByLabel(/medical\.pdf/).check();
	await page.getByRole('button', { name: 'Save record' }).click();

	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alex Diver');
	await expect(row(page, 'Physician-approved medical clearance')).toContainText('Met');
	await expect(row(page, 'Physician-approved medical clearance')).toContainText('Current until');
});

test('dive count: below the minimum is not met; changing a verified record needs a reason', async ({ page }) => {
	await signIn(page);
	await openAlex(page);
	await page.getByRole('link', { name: 'Record At least 40 logged dives' }).click();
	await page.getByLabel('Verified', { exact: true }).check();
	await page.getByLabel('How it was verified').selectOption('reviewed_original');
	await page.getByLabel('Verified number of dives').fill('39');
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(row(page, 'At least 40 logged dives')).toContainText('Not met');
	await expect(row(page, 'At least 40 logged dives')).toContainText('39 of 40 dives');

	await page.getByRole('link', { name: 'Record At least 40 logged dives' }).click();
	await page.getByLabel('How it was verified').selectOption('reviewed_original');
	await page.getByLabel('Verified number of dives').fill('40');
	await page.getByLabel('Reason for changing a verified record').fill('Recounted with second logbook');
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(row(page, 'At least 40 logged dives')).toContainText('Met');

	await page.getByRole('link', { name: 'Record At least 40 logged dives' }).click();
	const history = page.getByRole('region', { name: 'History' }).or(page.locator('section', { has: page.getByRole('heading', { name: 'History' }) }));
	await expect(history).toContainText('Number: 40');
	await expect(history).toContainText('Reason: Recounted with second logbook');
	await expect(history).toContainText('Number: 39');
});

test('verification errors are shown and nothing is saved', async ({ page }) => {
	await signIn(page);
	await openAlex(page);
	await page.getByRole('link', { name: 'Record Rescue Diver or equivalent' }).click();
	await page.getByLabel('Verified', { exact: true }).check();
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page.getByRole('alert')).toContainText('Choose how it was verified');
	await expect(page.getByText('Nothing recorded yet.')).toBeVisible();
});

test('specialties are verified one item at a time', async ({ page }) => {
	await signIn(page);
	await openAlex(page);
	await page.getByRole('link', { name: 'Record Deep' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Specialty certifications or equivalent: Deep');
	await page.getByLabel('Verified', { exact: true }).check();
	await page.getByLabel('How it was verified').selectOption('reviewed_original');
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(row(page, 'Specialty certifications or equivalent')).toContainText('1 of 4 verified');
});

test('an expired credential shows on the candidate, the list and home', async ({ page }) => {
	await signIn(page);
	await openAlex(page);
	await page.getByRole('link', { name: 'Record Current Oxygen Administration Provider or equivalent, where permitted' }).click();
	await page.getByLabel('Verified', { exact: true }).check();
	await page.getByLabel('How it was verified').selectOption('reviewed_original');
	await page.getByLabel('Expiration date').fill(dayOffset(-1));
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(page.getByRole('heading', { name: 'Needs renewal' })).toBeVisible();

	await page.goto('/courses?attention=on');
	await expect(page.getByRole('row', { name: /Alex Diver/ })).toContainText('1 expired');
	await page.goto('/courses?track=idc');
	await expect(page.getByText('No courses match')).toBeVisible();

	await page.goto('/');
	const attention = page.locator('section', { has: page.getByRole('heading', { name: 'Needs attention' }) });
	await expect(attention).toContainText('Alex Diver');
	await expect(attention).toContainText('Expired');
});

test('an unknown candidate or requirement is a 404', async ({ page }) => {
	await signIn(page);
	expect((await page.goto('/courses/00000000-0000-4000-8000-000000000000'))?.status()).toBe(404);
	await openAlex(page);
	const url = page.url();
	expect((await page.goto(`${url}/verify/idc.dives`))?.status()).toBe(404);
});

test('one person, many courses: the next course starts fresh and reuses their documents', async ({ page }) => {
	await signIn(page);
	await page.goto('/people');
	await page.getByRole('link', { name: 'Alex Diver' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Alex Diver');
	await expect(page.getByRole('heading', { name: 'Courses' })).toBeVisible();

	await page.locator('select[name=track]').selectOption('dmc');
	await page.getByRole('button', { name: 'Start course' }).click();
	await expect(page.getByRole('alert')).toContainText('already enrolled');

	await page.getByRole('link', { name: 'Divemaster (DMC)' }).click();
	await page.getByLabel('Course status').selectOption('completed');
	await page.getByRole('button', { name: 'Save status' }).click();
	await expect(page.getByText('Divemaster (DMC) · Completed')).toBeVisible();

	await page.getByRole('link', { name: "Alex Diver's details and courses" }).click();
	await page.locator('select[name=track]').selectOption('idc');
	await page.getByRole('button', { name: 'Start course' }).click();
	await expect(page.getByText('Instructor (IDC) · Preparing')).toBeVisible();
	await expect(row(page, 'Physician-approved medical clearance')).toContainText('Not received');
	await expect(page.getByRole('link', { name: 'medical.pdf' })).toBeVisible();

	await page.getByRole('link', { name: 'Record Physician-approved medical clearance' }).click();
	await expect(page.getByLabel(/medical\.pdf/)).toBeVisible();

	await page.goto('/people');
	const alex = page.getByRole('row', { name: /Alex Diver/ });
	await expect(alex).toContainText('Divemaster (DMC): Completed');
	await expect(alex).toContainText(': Preparing');
});

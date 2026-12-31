import { DatabaseSync } from 'node:sqlite';
import { expect, test, type Page } from '@playwright/test';
import { dayOffset, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

// Three dates no form fills in by itself, so none can be taken for another.
const CERTIFIED = '2021-03-10';
const CHECKED = '2022-11-20';
const CORRECTED = '2021-04-11';
const LABEL = 'Initial certification date';

const certified = (page: Page) => page.getByLabel(LABEL);
const checked = (page: Page) => page.getByLabel('Verified on');
const method = (page: Page) => page.getByLabel('How it was verified');
const reason = (page: Page) => page.getByLabel('Reason for changing a verified record');
const state = (page: Page, name: string) => page.getByRole('radio', { name, exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Save record' }).click();
const history = (page: Page) => page.locator('section', { has: page.getByRole('heading', { name: 'History' }) }).getByRole('listitem');

/** Adds a person and returns the path of one of their requirements. */
async function requirement(page: Page, name: string, track = 'idc', id = 'idc.certified_6_months') {
	await signIn(page);
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill(name);
	await page.getByLabel('First course').selectOption(track);
	await page.getByRole('button', { name: 'Add person' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
	return `${new URL(page.url()).pathname}/verify/${id}`;
}

/** Checks the message by the field, the one by the button, and where the focus is. */
async function expectNotSaved(page: Page, field: ReturnType<typeof certified>, message: string | RegExp) {
	await expect(page.getByRole('alert')).toHaveText(message);
	await expect(page.getByRole('alert')).toBeInViewport();
	await expect(field).toHaveAccessibleDescription(message);
	await expect(field).toBeFocused();
	await expect(page.getByText(/^Not saved\./)).toBeVisible();
}

test('a date is recorded, comes back when reopened, and can be changed with a reason', async ({ page }) => {
	const path = await requirement(page, 'Robin Dates');
	await page.goto(path);
	await state(page, 'Received').check();
	await save(page);
	await expect(page.getByRole('status')).toHaveText('Saved as received.');

	await page.goto(path);
	await expect(certified(page)).toHaveValue('');
	await expect(checked(page)).toHaveValue(dayOffset(0));
	await certified(page).fill(CERTIFIED);
	await method(page).selectOption('paper_signoff');
	await checked(page).fill(CHECKED);
	await page.getByLabel('Notes').fill('Card seen in person');
	await save(page);
	const saved = page.getByRole('status');
	await expect(saved).toHaveText(`Saved as verified. ${LABEL}: ${CERTIFIED}. Proof checked on: ${CHECKED}.`);
	await expect(saved).toBeInViewport();

	await page.goBack();
	await expect(certified(page)).toHaveValue(CERTIFIED);
	await expect(checked(page)).toHaveValue(CHECKED);

	await page.goto(path);
	await expect(certified(page)).toHaveValue(CERTIFIED);
	await expect(checked(page)).toHaveValue(CHECKED);
	await expect(page.getByText('From the saved record. Change it if you have checked the proof again.')).toBeVisible();
	await expect(method(page)).toHaveValue('paper_signoff');
	await expect(page.getByLabel('Notes')).toHaveValue('Card seen in person');
	await expect(reason(page)).toHaveValue('');

	await certified(page).fill(CORRECTED);
	await save(page);
	await expectNotSaved(page, reason(page), /\S/);
	await expect(certified(page)).toHaveValue(CORRECTED);
	await reason(page).fill('Read the card again');
	await save(page);
	await expect(saved).toContainText(CORRECTED);

	await page.goto(path);
	await expect(certified(page)).toHaveValue(CORRECTED);
	await expect(checked(page)).toHaveValue(CHECKED);
	await expect(history(page)).toHaveCount(3);
	await expect(history(page).first()).toContainText(`${LABEL}: ${CORRECTED}`);
	await expect(history(page).nth(1)).toContainText(`${LABEL}: ${CERTIFIED}`);
});

test('dates the wrong way round are refused, and everything entered stays', async ({ page }) => {
	const path = await requirement(page, 'Robin Reversed');
	await page.goto(path);
	await certified(page).fill(CHECKED);
	await checked(page).fill(CERTIFIED);
	await method(page).selectOption('external_record');
	await page.getByLabel('Conducted by').fill('Jordan Smith');
	await page.getByLabel('Their member number').fill('SDI 777');
	await page.getByLabel('Document type').selectOption('logbook');
	await page.getByLabel('Notes').fill('Two cards');
	await save(page);
	await expectNotSaved(page, certified(page), new RegExp(`${CHECKED}.*cannot be after the day you checked the proof \\(${CERTIFIED}\\)`));
	await expect(certified(page)).toHaveValue(CHECKED);
	await expect(checked(page)).toHaveValue(CERTIFIED);
	await expect(method(page)).toHaveValue('external_record');
	await expect(page.getByLabel('Conducted by')).toHaveValue('Jordan Smith');
	await expect(page.getByLabel('Their member number')).toHaveValue('SDI 777');
	await expect(page.getByLabel('Document type')).toHaveValue('logbook');
	await expect(page.getByLabel('Notes')).toHaveValue('Two cards');
	await expect(page.getByText('Nothing recorded yet.')).toBeVisible();
});

test('half a date is named, and one left in a hidden field does not stop another state', async ({ page }) => {
	const path = await requirement(page, 'Robin Partial');
	await page.goto(path);
	await method(page).selectOption('paper_signoff');
	await certified(page).focus();
	await page.keyboard.type('0310');
	await save(page);
	await expectNotSaved(page, certified(page), /\S/);
	await expect(page.getByText('Nothing recorded yet.')).toBeVisible();
	await state(page, 'Received').check();
	await save(page);
	await expect(page.getByRole('status')).toHaveText('Saved as received.');
});

test('a record from before the dates were checked opens with a warning until both are right', async ({ page }) => {
	const path = await requirement(page, 'Robin Earlier');
	await page.goto(path);
	await certified(page).fill(CERTIFIED);
	await checked(page).fill(CHECKED);
	await method(page).selectOption('paper_signoff');
	await save(page);
	await expect(page.getByRole('status')).toContainText(CERTIFIED);
	// The app refuses this now, so the record is added the way an older version would have stored it.
	const db = new DatabaseSync('test-results/e2e-data/trainer-ledger.sqlite');
	db.prepare(
		`INSERT INTO verifications (id, enrollment_id, requirement_id, pack_id, pack_version, state, value_date, verifier, method, verified_on, recorded_at, recorded_by, supersedes_id)
		 SELECT 'before-the-check', enrollment_id, requirement_id, pack_id, pack_version, state, verified_on, verifier, method, value_date, ?, recorded_by, id FROM verifications WHERE enrollment_id = ?`
	).run(new Date().toISOString(), path.split('/')[2]);
	db.close();

	await page.goto(path);
	await expect(certified(page)).toHaveValue(CHECKED);
	await expect(checked(page)).toHaveValue(CERTIFIED);
	await expect(page.getByTestId('reversed')).toContainText(`${CHECKED}, proof checked ${CERTIFIED}`);
	await certified(page).fill(CERTIFIED);
	await checked(page).fill(CHECKED);
	await reason(page).fill('The dates were the wrong way round');
	await save(page);
	await expect(page.getByRole('status')).toContainText(`${LABEL}: ${CERTIFIED}. Proof checked on: ${CHECKED}.`);
	await page.goto(path);
	await expect(page.getByTestId('reversed')).toHaveCount(0);
});

test('without scripts, saved values come back, and an emptied field stays empty when the form is rejected', async ({ browser }) => {
	const context = await browser.newContext({ javaScriptEnabled: false });
	const page = await context.newPage();
	const path = await requirement(page, 'Robin Plain', 'dmc', 'paper.medical');
	const approved = page.getByLabel('Physician approval date');
	const expiry = page.getByLabel('Form expiry, if shorter');
	await page.goto(path);
	await approved.fill(CERTIFIED);
	await expiry.fill(CORRECTED);
	await checked(page).fill(CHECKED);
	await method(page).selectOption('paper_signoff');
	await page.getByLabel('Notes').fill('Signed form');
	await save(page);
	await expect(page.getByRole('status')).toHaveText(`Saved as verified. Physician approval date: ${CERTIFIED}. Expires: ${CORRECTED}. Proof checked on: ${CHECKED}.`);

	await page.goto(path);
	await expect(approved).toHaveValue(CERTIFIED);
	await expect(expiry).toHaveValue(CORRECTED);
	await expect(checked(page)).toHaveValue(CHECKED);
	for (const field of [approved, expiry, checked(page), page.getByLabel('Notes')]) await field.fill('');
	await reason(page).fill('Checking blanks');
	await save(page);
	await expect(page.getByRole('alert')).toHaveText('Enter the verification date.');
	for (const field of [approved, expiry, checked(page), page.getByLabel('Notes')]) await expect(field).toHaveValue('');
	await expect(reason(page)).toHaveValue('Checking blanks');
	await context.close();
});

test('IEC progress starts from the state it is in and says what was saved', async ({ page }) => {
	await requirement(page, 'Robin Progress', 'iec');
	await expect(page.getByLabel('IEC state')).toHaveValue('scheduled');
	await page.getByLabel('IEC state').selectOption('in_progress');
	await page.locator('#iec').getByLabel('Date', { exact: true }).fill(CHECKED);
	await page.getByRole('button', { name: 'Save IEC progress' }).click();
	await expect(page.getByRole('status')).toHaveText(`Saved: IEC in progress, ${CHECKED}.`);
	await expect(page.getByLabel('IEC state')).toHaveValue('in_progress');
});

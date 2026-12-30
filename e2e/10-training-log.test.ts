import { expect, test, type Page } from '@playwright/test';
import { dayOffset, png, signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const row = (page: Page, label: string) => page.getByRole('row').filter({ has: page.getByText(label, { exact: true }) });
const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true }).click();
const records = (page: Page) => page.getByRole('list', { name: 'Records' }).getByRole('listitem');

async function addPerson(page: Page, name: string, course: string) {
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill(name);
	await page.getByLabel('First course').selectOption(course);
	await page.getByRole('button', { name: 'Add person' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
}
async function openCourse(page: Page, name: string) {
	await page.goto('/courses');
	await page.getByRole('link', { name }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
}
async function fillSession(page: Page, start: string, end: string) {
	await page.getByLabel('Category').selectOption('open');
	await page.getByLabel('Activity, topic or class').fill('Navigation');
	await page.getByLabel('Date', { exact: true }).fill(dayOffset(-3));
	await page.getByLabel('Start', { exact: true }).fill(start);
	await page.getByLabel('End', { exact: true }).fill(end);
	await page.getByLabel('Took part as').selectOption('student');
}
const fitsPhone = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth), page.url()).toBeLessThanOrEqual(390);

test('record hours for a group on a phone, then the next part of the session', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	await addPerson(page, 'Robin Reef', 'dmc');
	await addPerson(page, 'Casey Current', 'dmc');
	await expect(row(page, 'At least 40 course hours')).toContainText('0 h of 40 h');
	await page.getByRole('link', { name: 'Log At least 40 course hours' }).click();
	await expect(page.getByLabel('Casey Current')).toBeChecked();
	await expect(page.getByLabel('Robin Reef')).not.toBeChecked();
	await page.getByLabel('Robin Reef').check();
	await fillSession(page, '09:00', '11:30');
	await page.getByLabel('Directly supervised').check();
	await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Pat Trainer');
	await fitsPhone(page);

	// A problem keeps what was typed.
	await save(page);
	await expect(page.getByRole('alert')).toContainText('role of the supervising professional');
	await expect(page.getByLabel('Start', { exact: true })).toHaveValue('09:00');
	await expect(page.getByLabel('Robin Reef')).toBeChecked();
	await page.getByLabel('Role').selectOption('instructor');
	await save(page);
	await expect(page.getByRole('status')).toContainText('Saved 2 records, waiting to be verified');
	await fitsPhone(page);

	await page.getByRole('link', { name: 'Add the next part of this session' }).click();
	await expect(page.getByLabel('Start', { exact: true })).toHaveValue('11:30');
	await expect(page.getByLabel('Casey Current')).toBeChecked();
	await expect(page.getByLabel('Robin Reef')).toBeChecked();
	await expect(page.getByLabel('Category')).toHaveValue('');
	await expect(page.getByLabel('Directly supervised')).not.toBeChecked();

	await page.getByLabel('Category').selectOption('academic');
	await page.getByLabel('Start', { exact: true }).fill('11:00');
	await page.getByLabel('End', { exact: true }).fill('12:00');
	await save(page);
	await expect(page.getByRole('alert')).toContainText('This overlaps "Navigation"');
	await expect(page.getByRole('alert')).toContainText('split the session');
});

test('only verified hours count, one person at a time', async ({ page }) => {
	await signIn(page);
	await openCourse(page, 'Robin Reef');
	await expect(row(page, 'At least 40 course hours')).toContainText('0 h of 40 h · 2.5 h waiting to be verified');
	await expect(page.getByTestId('hours')).toContainText('+ 2.5 h waiting');
	await page.getByRole('link', { name: '1 record waiting to be verified' }).click();
	await records(page).getByRole('link', { name: 'Navigation' }).click();
	await expect(page.getByTestId('verifier')).toContainText('Verified by Pat Trainer (SDI 12345)');
	await page.getByRole('button', { name: 'Verify', exact: true }).click();
	await expect(page.getByRole('alert')).toContainText('Choose how it was verified');
	await page.getByLabel('How it was verified').selectOption('observed');
	await page.getByLabel(/Add photos or scans/).setInputFiles({ name: 'slate.png', mimeType: 'image/png', buffer: png(21) });
	await page.getByRole('button', { name: 'Verify', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Verified');

	await openCourse(page, 'Robin Reef');
	await expect(row(page, 'At least 40 course hours')).toContainText('2.5 h of 40 h');
	await expect(row(page, 'At least 30 hours directly supervised by an SDI instructor')).toContainText('2.5 h of 30 h');
	await expect(page.getByTestId('hours').getByRole('row', { name: /Open water/ })).toContainText('2.5 h / 2.5 h');
	await openCourse(page, 'Casey Current');
	await expect(row(page, 'At least 40 course hours')).toContainText('0 h of 40 h · 2.5 h waiting');
	await page.goto('/');
	await expect(page.locator('li', { hasText: 'Casey Current' })).toContainText('1 log record to verify');
});

test('a correction keeps the history and needs a new verification; a removed record stops counting', async ({ page }) => {
	await signIn(page);
	await openCourse(page, 'Robin Reef');
	await page.getByRole('link', { name: 'Open the log' }).click();
	await records(page).getByRole('link', { name: 'Navigation' }).click();
	await page.getByText('Correct this record').click();
	await page.getByLabel('End', { exact: true }).fill('10:30');
	await page.getByLabel('Reason for the correction').fill('Finished an hour early');
	await page.getByRole('button', { name: 'Save correction' }).click();
	await expect(page.getByRole('status')).toContainText('Correction saved');
	await expect(page.getByRole('heading', { name: 'Verify for Robin Reef' })).toBeVisible();
	const history = page.getByRole('region', { name: 'History' });
	await expect(history).toContainText('Reason: Finished an hour early');
	await expect(history).toContainText('2.5 h (150 min) → 1.5 h (90 min)');
	await expect(history.getByRole('link', { name: 'slate.png' })).toHaveCount(2);
	await expect(page.getByLabel(/slate\.png/)).toBeChecked();

	await page.getByText('Remove this record').click();
	await page.getByLabel('Reason for removing it').fill('Entered for the wrong day');
	await page.getByRole('button', { name: 'Remove record' }).click();
	await expect(page.getByRole('status')).toContainText('Removed');
	await expect(history).toContainText('Entered for the wrong day');
	await openCourse(page, 'Robin Reef');
	await expect(row(page, 'At least 40 course hours')).toContainText('0 h of 40 h');
	await expect(row(page, 'At least 40 course hours')).not.toContainText('waiting');
});

test('one dive supports several requirements and adds no hours', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	await openCourse(page, 'Robin Reef');
	await page.getByRole('link', { name: 'Log 10 open water training dives' }).click();
	await page.getByRole('checkbox', { name: 'Training dive' }).check();
	await page.getByRole('checkbox', { name: 'Guided dive' }).check();
	await page.getByLabel('Activity', { exact: true }).fill('Quarry tour');
	await page.getByLabel('Site').fill('Old quarry');
	await page.getByLabel('Minutes', { exact: true }).fill('19');
	await page.getByLabel('Depth').fill('12');
	await page.getByLabel('Unit').selectOption('m');
	await page.getByLabel('Environment and conditions').fill('Cold, low visibility');
	await page.getByLabel('Took part as').selectOption('leading');
	await page.getByLabel('Role').selectOption('instructor');
	await fitsPhone(page);
	await save(page);
	await records(page).getByRole('link', { name: 'Quarry tour' }).click();
	await fitsPhone(page);
	await page.getByLabel('How it was verified').selectOption('observed');
	await page.getByRole('button', { name: 'Verify', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Verified');
	await openCourse(page, 'Robin Reef');
	await expect(row(page, '10 open water training dives')).toContainText('0 of 10 · 1 recorded but not qualifying');
	await expect(row(page, '4 guided dives across varied locations and conditions')).toContainText('1 of 4');
	await expect(row(page, 'At least 40 course hours')).toContainText('0 h of 40 h');
	await fitsPhone(page);
});

test('the graduation logbook takes either alternative, and measured requirements cannot be ticked by hand', async ({ page }) => {
	await signIn(page);
	await openCourse(page, 'Robin Reef');
	const course = page.url();
	const logbook = 'Graduation logbook: 60 dives, or 50 dives with 25 hours underwater';
	await page.getByRole('link', { name: `Record ${logbook}` }).click();
	await page.getByLabel('Verified', { exact: true }).check();
	await page.getByLabel('How it was verified').selectOption('reviewed_original');
	await page.getByLabel('Verified number of dives').fill('50');
	await page.getByLabel('Verified hours underwater').fill('25');
	await page.getByRole('button', { name: 'Save record' }).click();
	await expect(row(page, logbook)).toContainText('50 dives, 25 h underwater');
	await expect(row(page, logbook)).toContainText('Met');
	await page.goto(`${course}/verify/dmc.hours.total`);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Training log');
});

test('incoming IEC: paper hours need the paper, evaluations need another trainer, and closure waits for both', async ({ page }) => {
	await signIn(page);
	await openCourse(page, 'Sam Incoming');
	const closure = page.getByTestId('closure').getByRole('listitem').filter({ hasText: 'Training hours and evaluations' });
	await expect(closure).toContainText('9 outstanding');
	await page.getByRole('link', { name: 'Log 40 directly supervised IDC hours' }).click();
	await expect(page.getByLabel('Person')).not.toHaveValue('');
	await page.getByLabel('Phase').selectOption('idc');
	await page.getByLabel('Paper record').fill('IDC/IEC Tracking Sheet');
	await page.getByLabel('First date covered').fill(dayOffset(-60));
	await page.getByLabel('Last date covered').fill(dayOffset(-20));
	await page.getByLabel('Academic, total').fill('50');
	await page.getByLabel('Academic, direct').fill('30.5');
	await page.getByLabel('Open water, total').fill('40');
	await page.getByLabel('Open water, direct').fill('9.5');
	await page.getByLabel('Name', { exact: true }).fill('Jordan Smith');
	await page.getByLabel('Member number').fill('SDI 777');
	await page.getByLabel('Role').selectOption('course_director');
	await save(page);
	await expect(page.getByRole('status')).toContainText('Saved 2 records');

	for (let left = 2; left > 0; left--) {
		await page.goto('/training?state=pending&kind=external_total');
		await expect(records(page)).toHaveCount(left);
		await records(page).first().getByRole('link').click();
		await page.getByLabel('How it was verified').selectOption('paper_signoff');
		await page.getByLabel(/sheet-front\.png/).check();
		await page.getByRole('button', { name: 'Verify', exact: true }).click();
		await expect(page.getByRole('status')).toContainText('Verified');
	}
	await openCourse(page, 'Sam Incoming');
	await expect(row(page, '40 directly supervised IDC hours')).toContainText('Met');
	await expect(row(page, 'At least 100 course hours, including approved prior credit')).toContainText('90 h of 100 h');
	await expect(page.getByTestId('hours')).toContainText('90 h from paper');

	await page.getByRole('link', { name: 'Log IEC: full open water lesson passed' }).click();
	await page.getByLabel('Phase').selectOption('iec');
	await page.getByLabel('What was evaluated').selectOption('open');
	await page.getByLabel('Topic').fill('Mask clearing');
	await page.getByLabel('Result').selectOption('passed');
	await page.getByLabel(/Full lesson/).check();
	await page.getByLabel('Name', { exact: true }).fill('Jordan Smith');
	await page.getByLabel('Member number').fill('777');
	await page.getByLabel('Role').selectOption('instructor_trainer');
	await save(page);
	await expect(page.getByRole('alert')).toContainText('must be evaluated by a different instructor trainer');
	await page.getByLabel('Name', { exact: true }).fill('Pat Trainer');
	await page.getByLabel('Member number').fill('SDI 12345');
	await save(page);
	await records(page).getByRole('link', { name: 'Mask clearing' }).click();
	await page.getByLabel('How it was verified').selectOption('observed');
	await page.getByRole('button', { name: 'Verify', exact: true }).click();
	await expect(page.getByRole('status')).toContainText('Verified');
	await openCourse(page, 'Sam Incoming');
	await expect(row(page, 'IEC: full open water lesson passed')).toContainText('1 of 1');
	await expect(closure).toContainText('8 outstanding');
	await expect(page.getByText('Closure: Open')).toBeVisible();
	await page.setViewportSize({ width: 390, height: 844 });
	await fitsPhone(page);
});

test('a presentation fills in the form but adds nothing until the trainer saves', async ({ page }) => {
	await signIn(page);
	await page.goto('/training/new?track=idc');
	const before = await page.getByRole('link', { name: /^Series/ }).count();
	expect(before).toBeGreaterThan(0);
	await page.getByRole('link', { name: /^Series/ }).first().click();
	await expect(page.getByText(/^Filled in from "Series/)).toBeVisible();
	await expect(page.getByLabel('Activity, topic or class')).toHaveValue(/^Series/);
	await expect(page.getByLabel('Category')).toHaveValue('');
	await expect(page.getByLabel('Directly supervised')).not.toBeChecked();
	await page.goto('/training');
	await expect(records(page).filter({ hasText: /^Series/ })).toHaveCount(0);
});

test('a course on a standards pack without training requirements says so', async ({ page }) => {
	await signIn(page);
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill('Drew Earlier');
	await page.getByLabel('First course').selectOption('iec');
	await page.getByLabel('Standards pack').selectOption({ index: 0 });
	await page.getByRole('button', { name: 'Add person' }).click();
	await expect(page.getByText('has no training requirements. Hours can be logged')).toBeVisible();
	await expect(page.getByTestId('closure')).toContainText('no training requirements to measure against');
});

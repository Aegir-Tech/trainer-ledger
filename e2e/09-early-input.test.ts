import { expect, test, type Page } from '@playwright/test';
import { png, signIn } from './helpers.ts';

const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

// Pages arrive as finished HTML and can be used before their JavaScript has loaded. What was entered must still be there after it has.

/** Opens a page with its scripts held back; the returned function lets them run. */
async function holdScripts(page: Page, path: string) {
	let release!: () => void;
	const held = new Promise<void>((resolve) => (release = resolve));
	await page.route(/\/_app\/.*\.js$/, async (route) => {
		await held;
		await route.continue();
	});
	await page.goto(path, { waitUntil: 'domcontentloaded' });
	return release;
}

/** As above, but the returned function also waits until the page has started. */
async function openBeforeScripts(page: Page, path: string) {
	// The theme control shows the stored choice only once the page's JavaScript runs.
	await page.goto('/health');
	await page.evaluate(() => localStorage.setItem('theme', 'light'));
	const release = await holdScripts(page, path);
	await expect(page.getByLabel('Theme')).toHaveValue('system');
	return async () => {
		release();
		await expect(page.getByLabel('Theme')).toHaveValue('light');
		await page.unrouteAll({ behavior: 'wait' });
	};
}

/** Changes every control a person could use and notes on each one what it was given. */
const changeEverything = (page: Page) =>
	page.locator('main').evaluate((main) => {
		const all = [...main.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>('input, select, textarea')].filter(
			(c) => !c.disabled && !['hidden', 'file'].includes(c.type) && !('readOnly' in c && c.readOnly)
		);
		const groups = new Set<string>();
		for (const c of all) {
			if (c instanceof HTMLSelectElement) c.selectedIndex = [...c.options].findLastIndex((o) => !o.selected && !o.disabled);
			else if (c.type === 'checkbox') c.click();
			else if (c.type === 'radio') {
				if (!groups.has(c.name)) all.find((r) => r.name === c.name && !(r as HTMLInputElement).checked)!.click();
				groups.add(c.name);
			} else c.value = { date: '2020-02-02', number: '7', email: 'early@example.com' }[c.type] ?? 'typed early';
		}
		for (const c of all) c.dataset.early = c instanceof HTMLInputElement && ['checkbox', 'radio'].includes(c.type) ? String(c.checked) : c.value;
		return all.length;
	});

/** What the changed controls that are still on the page hold now, beside what they were given. */
const held = (page: Page) =>
	page.locator('main [data-early]').evaluateAll((all) =>
		(all as HTMLInputElement[]).map((c) => ({ name: c.name, given: c.dataset.early, holds: ['checkbox', 'radio'].includes(c.type) ? String(c.checked) : c.value }))
	);

const firstLink = async (page: Page, from: string, selector: string) => {
	await page.goto(from);
	return (await page.locator(selector).first().getAttribute('href'))!;
};

async function expectKept(page: Page, path: string) {
	const start = await openBeforeScripts(page, path);
	const changed = await changeEverything(page);
	expect(changed, path).toBeGreaterThan(0);
	await start();
	const now = await held(page);
	expect(now, path).toHaveLength(changed);
	expect(now.filter((c) => c.holds !== c.given), path).toEqual([]);
}

test('what is entered before the scripts load is kept on every form page', async ({ page }) => {
	await expectKept(page, '/login');
	await signIn(page);
	const person = await firstLink(page, '/people', 'main a[href^="/people/"]:not([href="/people/new"])');
	const course = await firstLink(page, '/courses', 'main a[href^="/courses/"]');
	const verify = ['dmc.age', 'dmc.dives', 'dmc.first_aid', 'paper.medical'].map((r) => `${course}/verify/${r}`);
	const paper = await firstLink(page, '/documents', 'main a[href^="/documents/"]');
	for (const path of ['/people', '/people/new', person, '/courses', course, ...verify, '/documents', paper, '/settings', '/training']) await expectKept(page, path);
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill('Early Bird');
	await page.getByLabel('First course').selectOption('dmc');
	await click(page, 'Add person');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Early Bird');
	const open = page.url().split('/').at(-1);
	for (const kind of ['session', 'activity', 'external_total']) await expectKept(page, `/training/new?course=${open}&kind=${kind}`);
	for (const kind of ['evaluation', 'credit']) await expectKept(page, `/training/new?track=idc&kind=${kind}`);

	// A requirement not recorded yet, and the same one reopened with its saved values filled in.
	await page.goto('/people/new');
	await page.getByLabel('Full name').fill('Early Instructor');
	await page.getByLabel('First course').selectOption('idc');
	await click(page, 'Add person');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Early Instructor');
	const dated = `${new URL(page.url()).pathname}/verify/idc.certified_6_months`;
	await expectKept(page, dated);
	await page.goto(dated);
	await page.getByLabel('Initial certification date').fill('2019-05-06');
	await page.getByLabel('How it was verified').selectOption('paper_signoff');
	await click(page, 'Save record');
	await expect(page.getByRole('status')).toContainText('2019-05-06');
	await expectKept(page, dated);

	await page.goto(`/training/new?course=${open}`);
	await page.getByLabel('Category').selectOption('academic');
	await page.getByLabel('Activity, topic or class').fill('Early input');
	await page.getByLabel('Minutes').fill('5');
	await page.getByLabel('Took part as').selectOption('student');
	await click(page, 'Save');
	await page.getByRole('link', { name: 'Early input' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Early input');
	await expectKept(page, new URL(page.url()).pathname);
});

test('photos chosen before the scripts load can still be named', async ({ page }) => {
	await signIn(page);
	const person = await firstLink(page, '/people', 'main a[href^="/people/"]:not([href="/people/new"])');
	const start = await openBeforeScripts(page, person);
	await page.getByLabel('Document type').selectOption('logbook');
	await page.getByLabel('Photos or files').setInputFiles([1, 2].map((n) => ({ name: 'image.png', mimeType: 'image/png', buffer: png(n) })));
	await expect(page.getByLabel(/^Name \d/)).toHaveCount(0);
	await start();
	await page.getByLabel('Name 2: image.png').fill('Named late');
	await click(page, 'Upload');
	await expect(page.getByRole('status')).toHaveText(/^Uploaded Logbook evidence, .* \(1 of 2\), Named late\.$/);
});

test('proof chosen before the scripts load still brings its method', async ({ page }) => {
	await signIn(page);
	const course = await firstLink(page, '/courses', 'main a[href^="/courses/"]');
	const start = await openBeforeScripts(page, `${course}/verify/paper.liability_release`);
	await expect(page.getByLabel('How it was verified')).toHaveValue('');
	await page.getByLabel('Files').setInputFiles({ name: 'release.png', mimeType: 'image/png', buffer: png(5) });
	await start();
	await expect(page.getByLabel('How it was verified')).toHaveValue('reviewed_original');
});

test('a stored document chosen before the scripts load stays chosen, and can then be viewed', async ({ page }) => {
	await signIn(page);
	const person = await firstLink(page, '/people', 'main a[href^="/people/"]:not([href="/people/new"])');
	await page.goto(person);
	await page.getByLabel('Document type').selectOption('other');
	await page.getByLabel('Photos or files').setInputFiles({ name: 'early-choice.png', mimeType: 'image/png', buffer: png(6) });
	await click(page, 'Upload');
	await expect(page.getByRole('status')).toContainText('early-choice.png');
	const course = await page.locator('main a[href^="/courses/"]').first().getAttribute('href');
	const start = await openBeforeScripts(page, `${course}/verify/paper.liability_release`);
	const box = page.getByRole('checkbox', { name: /^early-choice\.png/ });
	await box.check();
	await start();
	await expect(box).toBeChecked();
	await expect(page.getByLabel('How it was verified')).toHaveValue('reviewed_original');
	await page.getByRole('link', { name: 'View early-choice.png' }).click();
	await expect(page.getByRole('dialog').getByRole('button', { name: 'Remove from evidence' })).toBeVisible();
});

test('a presentation can be set up before the scripts load', async ({ page }) => {
	await signIn(page);
	const start = await openBeforeScripts(page, '/presentations');
	const other = (await page.getByLabel(/^Course/).inputValue()) === 'idc' ? 'dmc' : 'idc';
	await page.getByLabel(/^Course/).selectOption(other);
	await page.getByLabel(/^Presentation/).selectOption({ label: 'Series 2: Professional development' });
	await page.getByRole('radio', { name: /^Single screen/ }).check();
	await start();
	await expect(page.getByLabel(/^Course/)).toHaveValue(other);
	await expect(page.getByLabel(/^Presentation/)).toHaveValue(`${other}/s2`);
	await expect(page.getByRole('radio', { name: /^Single screen/ })).toBeChecked();

	const again = await openBeforeScripts(page, '/presentations');
	await page.getByLabel(/^Presentation/).selectOption({ label: 'Series 2: Professional development' });
	await page.getByRole('checkbox').first().check();
	await again();
	await expect(page.getByLabel(/^Presentation/)).toHaveValue(/\/s2$/);
	await expect(page.getByRole('checkbox').first()).toBeChecked();

	await click(page, 'Start');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Series 2: Professional development');
	await expectKept(page, new URL(page.url()).pathname);
	await expect(page.getByRole('checkbox', { checked: true })).toHaveCount(0);
	// The last slide adds what is still to mark.
	const topics = page.getByRole('navigation', { name: 'Topics' }).getByRole('button');
	await topics.last().click();
	await expect(page.getByTestId('before-ending')).toBeVisible();
	await expectKept(page, new URL(page.url()).pathname);
	await topics.first().click();
	await expect(page.getByTestId('before-ending')).toHaveCount(0);
	await click(page, 'End presentation');
	await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible();
});

test('a theme chosen before the scripts load applies and is remembered', async ({ page }) => {
	const release = await holdScripts(page, '/login');
	await page.getByLabel('Theme').selectOption('dark');
	release();
	await expect(page.locator('html')).toHaveClass(/dark/);
	expect(await page.evaluate(() => localStorage.getItem('theme'))).toBe('dark');
});

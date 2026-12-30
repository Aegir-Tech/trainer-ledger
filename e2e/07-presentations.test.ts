import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

const overrides = path.join('test-results', 'e2e-custom', 'overrides');
const slide = (page: Page) => page.getByTestId('presenter-slide');
const onScreen = (page: Page) => page.getByTestId('on-screen');
const topicRow = (page: Page, title: string) => page.getByRole('navigation', { name: 'Topics' }).getByRole('listitem').filter({ hasText: title });
const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

async function start(page: Page, attending: string[], series = 'Series 1: Orientation') {
	await page.goto('/presentations');
	await page.getByLabel(/^Course/).selectOption('dmc');
	await page.getByLabel(/^Presentation/).selectOption({ label: series });
	for (const name of attending) await page.getByRole('checkbox', { name }).check();
	await click(page, 'Start');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(series);
}

async function resume(page: Page) {
	await page.goto('/presentations');
	await page.getByTestId('open-sessions').getByRole('link', { name: /Resume/ }).first().click();
	await expect(slide(page)).toBeVisible();
}

test('a presentation needs someone attending', async ({ page }) => {
	await signIn(page);
	for (const name of ['Riley Shore', 'Casey Reef']) {
		await page.goto('/people/new');
		await page.getByLabel('Full name').fill(name);
		await page.getByLabel('First course').selectOption('dmc');
		await click(page, 'Add person');
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
	}
	await page.goto('/presentations');
	await page.getByLabel(/^Course/).selectOption('dmc');
	await click(page, 'Start');
	await expect(page.getByRole('alert')).toContainText('at least one person');
});

test('one person absent for one topic: only that topic remains for them', async ({ page }) => {
	await signIn(page);
	await start(page, ['Riley Shore', 'Casey Reef']);
	await expect(slide(page)).toHaveText('Introduction to paperwork');
	await click(page, 'Mark slide covered');
	await expect(topicRow(page, 'Session zero')).toContainText('Partly covered');
	await click(page, 'Mark whole topic covered');
	await expect(page.getByText('Topic covered', { exact: true })).toHaveCount(2);

	await topicRow(page, 'Becoming a dive professional').getByRole('button').click();
	await expect(slide(page)).toHaveText('The transition');
	await page.getByRole('checkbox', { name: 'Casey Reef' }).uncheck();
	await page.getByLabel('Note for Riley Shore').fill('Strong on role modeling');
	await click(page, 'Mark slide covered');
	await expect(page.getByLabel('Note for Riley Shore')).toHaveValue('');
	await expect(page.getByRole('checkbox', { name: 'Casey Reef' })).not.toBeChecked();
	await click(page, 'Mark whole topic covered');
	await expect(topicRow(page, 'Becoming a dive professional')).toContainText('Still needed: Casey Reef');
	await topicRow(page, 'Roles, responsibilities').getByRole('button').click();
	await expect(page.getByRole('checkbox', { name: 'Casey Reef' })).toBeChecked();

	await resume(page);
	await expect(topicRow(page, 'Session zero')).toContainText('Covered by everyone');
	await expect(topicRow(page, 'Becoming a dive professional')).toContainText('Still needed: Casey Reef');
	await click(page, 'End presentation');
	await expect(page.getByText('Casey Reef: not covered').first()).toBeVisible();

	await start(page, ['Casey Reef']);
	await expect(slide(page)).toHaveText('The transition');
	await click(page, 'End presentation');
	await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible();
});

test('the course page shows what was covered, and requirements are untouched', async ({ page }) => {
	await signIn(page);
	await page.goto('/courses');
	await page.getByRole('link', { name: 'Riley Shore' }).click();
	const progress = page.getByTestId('progress-s1');
	await expect(progress).toContainText('2 of 10 topics covered');
	await progress.locator('summary').click();
	await expect(progress).toContainText('Strong on role modeling');
	await expect(page.locator('[id="dmc.age"]')).toContainText('Outstanding');
	await page.getByRole('link', { name: 'Start a presentation' }).click();
	await expect(page.getByRole('checkbox', { name: 'Riley Shore' })).toBeChecked();
});

test('a mistaken mark is corrected with a reason and stays in the record', async ({ page }) => {
	await signIn(page);
	await page.goto('/presentations');
	await page.getByTestId('ended-sessions').getByRole('link', { name: /Riley Shore/ }).click();
	await page.getByText('Correct a mistaken mark').click();
	await page.getByLabel('Person').selectOption({ label: 'Casey Reef' });
	await page.getByLabel('Topic marked by mistake').selectOption({ label: 'Session zero: prerequisites and paperwork' });
	await page.getByLabel('Reason').fill('Arrived late');
	await click(page, 'Mark as not covered');
	await expect(page.getByRole('status')).toHaveText('Correction recorded.');
	await page.getByText(/^Record \(/).click();
	await expect(page.getByText('Arrived late').first()).toBeVisible();
	await expect(page.getByRole('listitem').filter({ hasText: 'Casey Reef · Session zero' })).toHaveCount(4);
});

test('the audience window follows, reveals and pauses, and never carries notes or names', async ({ page, browser }) => {
	await signIn(page);
	await start(page, ['Riley Shore']);
	await topicRow(page, 'Session zero').getByRole('button').click();
	await expect(slide(page)).toHaveText('Introduction to paperwork');
	const popup = page.waitForEvent('popup');
	await click(page, 'Open audience window');
	const own = await popup;
	await expect(own.getByRole('heading', { level: 1 })).toHaveText('Introduction to paperwork');
	expect(await own.content()).not.toMatch(/Riley|Pat Trainer|Signed in|Explain the purpose/);

	await click(page, 'Get a link for another screen');
	const link = await page.getByLabel('Link for one screen').inputValue();
	const guest = await browser.newContext();
	const tv = await guest.newPage();
	const seen: string[] = [];
	tv.on('response', async (r) => {
		if (r.url().endsWith('/state')) seen.push(await r.text().catch(() => ''));
	});
	await tv.goto(link);
	await expect(tv.getByRole('heading', { level: 1 })).toHaveText('Introduction to paperwork');

	await page.locator('body').press('ArrowRight');
	await expect(slide(page)).toHaveText('Reviewing paperwork');
	await expect(tv.getByRole('heading', { level: 1 })).toHaveText('Reviewing paperwork');
	await expect(tv.getByText('Explain the process')).toHaveCount(0);
	await page.locator('body').press('ArrowRight');
	await expect(tv.getByText('Explain the process')).toBeVisible();
	await page.locator('body').press('p');
	await expect(tv.getByText('Paused')).toBeVisible();
	await expect(tv.getByText('Reviewing paperwork')).toHaveCount(0);
	await page.locator('body').press('p');
	await expect(tv.getByRole('heading', { level: 1 })).toHaveText('Reviewing paperwork');

	await click(page, 'Look ahead without the audience');
	await click(page, 'Next');
	await expect(slide(page)).toHaveText('The transition');
	await expect(onScreen(page)).toContainText('Reviewing paperwork');
	await tv.waitForResponse((r) => r.url().endsWith('/state'));
	await expect(tv.getByRole('heading', { level: 1 })).toHaveText('Reviewing paperwork');
	await click(page, 'Show this slide');
	await expect(tv.getByRole('heading', { level: 1 })).toHaveText('The transition');

	expect(seen.length).toBeGreaterThan(2);
	expect(seen.join() + (await tv.content())).not.toMatch(/Riley|Pat Trainer|Explain the purpose|s1\./);
	for (const p of ['/', '/presentations', '/documents']) {
		await tv.goto(p);
		await expect(tv).toHaveURL(/\/login$/);
	}

	await tv.goto(link);
	await expect(tv.getByRole('heading', { level: 1 })).toHaveText('The transition');
	await click(page, 'End presentation');
	await expect(tv.getByText('This presentation has ended')).toBeVisible();
	await expect(own.getByText('This presentation has ended')).toBeVisible();
	const unknown = link.replace(/[^/]+$/, 'x'.repeat(43));
	for (const url of [link, unknown]) expect((await tv.goto(url))!.status()).toBe(404);
	const [ended, never] = await Promise.all([link, unknown].map((u) => guest.request.get(`${u}/state`)));
	expect([ended.status(), await ended.text()]).toEqual([never.status(), await never.text()]);
	await guest.close();
});

test('single screen shows slides and controls, and never notes, names or the menu', async ({ page, browser }) => {
	await signIn(page);
	await page.goto('/presentations');
	await page.getByLabel(/^Course/).selectOption('dmc');
	await page.getByLabel(/^Presentation/).selectOption({ label: 'Series 1: Orientation' });
	await page.getByRole('checkbox', { name: 'Casey Reef' }).check();
	await page.getByRole('radio', { name: /^Single screen/ }).check();
	await click(page, 'Start');
	await expect(page).toHaveURL(/\/screen$/);
	const url = page.url();
	const title = page.getByRole('heading', { level: 1 });
	const key = (k: string) => page.locator('body').press(k);
	await expect(title).toHaveText('Introduction to paperwork');

	// Go to a slide with a known takeaway, then look ahead, so the two positions differ.
	await page.getByRole('link', { name: 'Notes and attendance' }).click();
	await topicRow(page, 'Session zero').getByRole('button').click();
	await expect(slide(page)).toHaveText('Introduction to paperwork');
	await click(page, 'Next');
	await expect(slide(page)).toHaveText('Reviewing paperwork');
	await click(page, 'Look ahead without the audience');
	await topicRow(page, 'Roles, responsibilities').getByRole('button').click();
	await expect(onScreen(page)).toContainText('Reviewing paperwork');
	await page.getByRole('link', { name: 'Switch to single screen' }).click();

	await expect(title).toHaveText('Reviewing paperwork');
	await expect(page.getByText('Explain the process')).toHaveCount(0);
	const source = await (await page.request.get(url)).text();
	expect(source).toContain('Reviewing paperwork');
	expect(source).not.toMatch(/Casey|Riley|Explain the p/);
	await expect(page.getByRole('navigation')).toHaveCount(0);
	await expect(page.getByText('Signed in as')).toHaveCount(0);

	await key('ArrowRight');
	await expect(page.getByText('Explain the process')).toBeVisible();
	await expect(title).toHaveText('Reviewing paperwork');
	await key('PageDown');
	await expect(title).toHaveText('The transition');
	await click(page, 'Previous');
	await expect(title).toHaveText('Reviewing paperwork');
	await key('p');
	await expect(page.getByText('Paused')).toBeVisible();
	await expect(title).toHaveCount(0);
	await click(page, 'Continue');
	await expect(title).toHaveText('Reviewing paperwork');

	const guest = await browser.newContext();
	const stranger = await guest.newPage();
	await stranger.goto(url);
	await expect(stranger).toHaveURL(/\/login$/);
	await guest.close();

	await page.getByRole('link', { name: 'Notes and attendance' }).click();
	await expect(slide(page)).toHaveText('Reviewing paperwork');
	await click(page, 'End presentation');
	await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible();
	await page.goto(url);
	await expect(page.getByText('This presentation has ended')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Next' })).toHaveCount(0);
});

test('shortcut keys are ignored while typing a note', async ({ page }) => {
	await signIn(page);
	await start(page, ['Riley Shore'], 'Series 2: Professional development');
	const first = await slide(page).textContent();
	await page.getByLabel('Note for Riley Shore').pressSequentially('proper');
	await page.getByLabel('Note for Riley Shore').press('ArrowRight');
	await expect(page.getByLabel('Note for Riley Shore')).toHaveValue('proper');
	await expect(onScreen(page)).toContainText('Showing');
	await expect(slide(page)).toHaveText(first!);
	await click(page, 'End presentation');
	await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible();
});

test('customize a slide, survive a broken file, and reset; a started session keeps its wording', async ({ page }) => {
	const file = path.join(overrides, 'mine.json');
	const id = 's2.relationships.discussion';
	const good = {
		format: 1,
		topic: 's2.relationships',
		baseVersion: '1.0.0',
		slides: { [id]: { title: 'Getting to know people', addQuestions: [{ id: 'local.club', text: 'Which local clubs could you mention?' }] } }
	};
	mkdirSync(overrides, { recursive: true });
	const reload = async () => {
		await page.goto('/presentations/content');
		await click(page, 'Reload content');
		await expect(page.getByRole('status')).toBeVisible();
	};
	await signIn(page);
	writeFileSync(file, JSON.stringify(good));
	await reload();
	await expect(page.getByTestId('change')).toHaveCount(2);

	await start(page, ['Riley Shore'], 'Series 2: Professional development');
	await expect(slide(page)).toHaveText('Getting to know people');
	await expect(page.getByText('Which local clubs could you mention?')).toBeVisible();
	const session = page.url();

	writeFileSync(file, '{ "format": 1,');
	await reload();
	await expect(page.getByRole('alert')).toContainText('last valid copy is in use');
	await expect(page.getByTestId('change')).toHaveCount(2);

	const question = { id: 'local.club', text: 'Q?' };
	writeFileSync(file, JSON.stringify({ ...good, slides: { [id]: { addQuestions: [question, question] } } }));
	await reload();
	await expect(page.getByRole('alert')).toContainText('duplicate id local.club');

	writeFileSync(file, JSON.stringify(good));
	await reload();
	await click(page, 'Reset slide: Building student relationships');
	await expect(page.getByRole('status')).toContainText('Back to the default');
	await expect(page.getByText('None. Every topic uses the default wording.')).toBeVisible();

	await page.goto(session);
	await expect(slide(page)).toHaveText('Getting to know people');
	await click(page, 'End presentation');
	await expect(page.getByRole('heading', { name: 'Topics' })).toBeVisible();
	rmSync(file, { force: true });
});

test('presentation pages fit a phone in light and dark', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	await start(page, ['Riley Shore', 'Casey Reef']);
	const presenter = page.url();
	await click(page, 'Get a link for another screen');
	const link = await page.getByLabel('Link for one screen').inputValue();
	const ended = async () => {
		await page.goto('/presentations');
		return page.getByTestId('ended-sessions').getByRole('link').first().getAttribute('href');
	};
	const old = (await ended())!;
	for (const theme of ['light', 'dark']) {
		await page.evaluate((t) => localStorage.setItem('theme', t), theme);
		for (const p of ['/presentations', presenter, `${presenter}/screen`, old, '/presentations/content', link]) {
			await page.goto(p);
			expect(await page.evaluate(() => document.documentElement.scrollWidth), `${theme} ${p}`).toBeLessThanOrEqual(390);
		}
	}
});

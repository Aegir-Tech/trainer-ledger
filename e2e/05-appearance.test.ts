import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('dark mode can be chosen and is remembered', async ({ page }) => {
	await signIn(page);
	await expect(page.locator('html')).not.toHaveClass(/dark/);
	await page.getByLabel('Theme').selectOption('dark');
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.reload();
	await expect(page.locator('html')).toHaveClass(/dark/);
	await page.getByLabel('Theme').selectOption('light');
	await expect(page.locator('html')).not.toHaveClass(/dark/);
});

test('system dark preference applies when no choice is saved', async ({ browser }) => {
	const context = await browser.newContext({ colorScheme: 'dark' });
	const page = await context.newPage();
	await page.goto('/login');
	await expect(page.locator('html')).toHaveClass(/dark/);
	await context.close();
});

test('pages use the width of a large screen', async ({ page }) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await signIn(page);
	await page.goto('/courses');
	const box = await page.locator('main').boundingBox();
	expect(box!.width).toBeGreaterThan(1400);
});

test('no page scrolls sideways on a phone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	await page.goto('/courses');
	await page.getByRole('link', { name: 'Alex Diver' }).first().click();
	await page.getByRole('heading', { level: 2, name: 'Prerequisites' }).waitFor();
	const candidate = page.url();
	const person = new URL(await (await page.getByRole('link', { name: "Alex Diver's details and courses" }).getAttribute('href'))!, page.url()).pathname;
	await page.goto('/documents');
	const paper = (await page.locator('main a[href^="/documents/"]').first().getAttribute('href'))!;
	for (const path of ['/', '/people', '/people/new', person, '/courses', '/documents', paper, '/settings', candidate, `${candidate}/verify/paper.medical`, '/training', '/training/new']) {
		await page.goto(path);
		expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
	}
});

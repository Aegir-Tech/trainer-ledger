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
	await page.goto('/candidates');
	const box = await page.locator('main').boundingBox();
	expect(box!.width).toBeGreaterThan(1400);
});

test('no page scrolls sideways on a phone', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await signIn(page);
	await page.goto('/candidates');
	await page.getByRole('link', { name: 'Alex Diver' }).click();
	await page.getByRole('heading', { level: 2, name: 'Prerequisites' }).waitFor();
	const candidate = page.url();
	for (const path of ['/', '/candidates', '/candidates/new', '/documents', '/settings', candidate, `${candidate}/verify/paper.medical`]) {
		await page.goto(path);
		expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBeLessThanOrEqual(390);
	}
});

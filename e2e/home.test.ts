import { expect, test } from '@playwright/test';

test('home page names the app', async ({ page }) => {
	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trainer Ledger');
});

test('health reports ok and the schema version', async ({ request }) => {
	const res = await request.get('/health');
	expect(res.status()).toBe(200);
	const body = await res.json();
	expect(body.status).toBe('ok');
	expect(body.schemaVersion).toBeGreaterThan(0);
});

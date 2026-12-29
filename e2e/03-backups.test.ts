import { expect, test } from '@playwright/test';
import { signIn } from './helpers.ts';

test('create a backup from settings and verify it', async ({ page }) => {
	await signIn(page);
	await page.getByRole('navigation').getByRole('link', { name: 'Settings' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Settings');
	await expect(page.getByText('No backups yet')).toBeVisible();

	await page.getByRole('button', { name: 'Back up now' }).click();
	await expect(page.getByRole('status')).toContainText('Backup created and verified');
	const row = page.getByRole('row', { name: /backup-/ });
	await expect(row).toContainText('2 documents');

	await row.getByRole('button', { name: 'Verify' }).click();
	await expect(page.getByRole('status')).toContainText('passed verification');
});

test('home shows document and backup counts', async ({ page }) => {
	await signIn(page);
	await expect(page.getByText('1 document', { exact: true })).toBeVisible();
	await expect(page.getByText(/Last backup/)).toBeVisible();
});

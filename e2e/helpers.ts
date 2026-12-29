import { expect, type Page } from '@playwright/test';

export const username = 'trainer';
export const password = 'a long enough password';

export async function signIn(page: Page) {
	await page.goto('/login');
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/$/);
}

export const png = (padding = 0) =>
	Buffer.concat([Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'), Buffer.alloc(padding)]);
export const pdf = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

const pad = (n: number) => String(n).padStart(2, '0');
/** A local calendar date `days` from today, as YYYY-MM-DD. */
export function dayOffset(days: number) {
	const d = new Date();
	d.setDate(d.getDate() + days);
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

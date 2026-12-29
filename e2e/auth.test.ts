import { expect, test } from '@playwright/test';

test.describe.configure({ mode: 'serial' });

const username = 'trainer';
const password = 'a long enough password';

test('health reports ok and the schema version without signing in', async ({ request }) => {
	const res = await request.get('/health');
	expect(res.status()).toBe(200);
	const body = await res.json();
	expect(body.status).toBe('ok');
	expect(body.schemaVersion).toBeGreaterThan(1);
});

test('first run sends every page to owner setup', async ({ page }) => {
	await page.goto('/');
	await expect(page).toHaveURL(/\/setup$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Set up Trainer Ledger');
});

test('setup rejects a short password and mismatched confirmation', async ({ page }) => {
	await page.goto('/setup');
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password', { exact: true }).fill('short');
	await page.getByLabel('Confirm password').fill('short');
	await page.getByRole('button', { name: 'Create owner account' }).click();
	await expect(page.getByRole('alert')).toContainText('12 characters');

	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByLabel('Confirm password').fill(password + 'x');
	await page.getByRole('button', { name: 'Create owner account' }).click();
	await expect(page.getByRole('alert')).toContainText('do not match');
});

test('setup creates the owner and signs in', async ({ page }) => {
	await page.goto('/setup');
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password', { exact: true }).fill(password);
	await page.getByLabel('Confirm password').fill(password);
	await page.getByRole('button', { name: 'Create owner account' }).click();
	await expect(page).toHaveURL(/\/$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Trainer Ledger');
	await expect(page.getByText(`Signed in as ${username}`)).toBeVisible();
});

test('setup is closed once an owner exists', async ({ page }) => {
	await page.goto('/setup');
	await expect(page).toHaveURL(/\/login$/);
});

test('sign out, wrong password, then sign in', async ({ page }) => {
	await page.goto('/login');
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill('not the password');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page.getByRole('alert')).toContainText('Wrong username or password');

	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/$/);

	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(/\/login$/);
	await page.goto('/');
	await expect(page).toHaveURL(/\/login$/);
});

test('the session cookie is HttpOnly and SameSite=Lax', async ({ page, context }) => {
	await page.goto('/login');
	await page.getByLabel('Username').fill(username);
	await page.getByLabel('Password').fill(password);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/$/);
	const cookie = (await context.cookies()).find((c) => c.name === 'tl_session');
	expect(cookie?.httpOnly).toBe(true);
	expect(cookie?.sameSite).toBe('Lax');
});

test('a cross-site form post is refused', async ({ request }) => {
	const res = await request.post('/login', {
		headers: { Origin: 'http://evil.example', 'Content-Type': 'application/x-www-form-urlencoded' },
		data: `username=${username}&password=${encodeURIComponent(password)}`
	});
	expect(res.status()).toBe(403);
});

import { spawn, type ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { testOidcEnv, testProvider } from '../src/lib/server/testing/oidc-provider.ts';

// A second copy of the built app, set up with a sign-in provider and its own empty data.
test.describe.configure({ mode: 'serial' });
const origin = 'http://127.0.0.1:4174';
const data = 'test-results/e2e-provider-data';
test.use({ baseURL: origin });

let provider: Awaited<ReturnType<typeof testProvider>>;
let server: ChildProcess;
let log = '';

test.beforeAll(async ({ request }) => {
	provider = await testProvider();
	rmSync(data, { recursive: true, force: true });
	server = spawn('node', ['server.js'], {
		env: {
			...process.env,
			...testOidcEnv(provider.issuer),
			PORT: '4174',
			HOST: '127.0.0.1',
			ORIGIN: origin,
			TRAINER_LEDGER_DATA_DIR: data,
			TRAINER_LEDGER_CUSTOM_CONTENT_DIR: `${data}/custom`
		}
	});
	for (const stream of [server.stdout, server.stderr]) stream!.on('data', (d) => (log += d));
	await expect(async () => expect((await request.get(`${origin}/health`)).ok()).toBe(true)).toPass({ timeout: 10_000 });
});
test.afterAll(() => {
	server?.kill();
	provider?.close();
});

const signIn = async (page: Page) => {
	await page.goto('/login');
	await page.getByRole('button', { name: 'Sign in with Example ID' }).click();
};

test('there is no setup page or password', async ({ page, request }) => {
	for (const path of ['/', '/setup', '/people']) {
		await page.goto(path);
		await expect(page).toHaveURL(`${origin}/login`);
	}
	await expect(page.getByLabel('Password')).toHaveCount(0);
	const post = (path: string) => request.post(path, { headers: { Origin: origin, Accept: 'text/html' }, form: { username: 'a', password: 'a long enough password', confirm: 'a long enough password' }, maxRedirects: 0 });
	expect((await post('/login?/password')).status()).toBe(404);
	expect((await post('/setup')).headers().location).toBe('/login');
});

test('another account is turned away without a session', async ({ page, context }) => {
	provider.claims = { oid: 'someone-else', name: 'Other Person' };
	await signIn(page);
	await expect(page.getByRole('alert')).toHaveText('That account cannot use this app.');
	expect(await context.cookies()).toEqual([]);
	await page.goto('/');
	await expect(page).toHaveURL(`${origin}/login`);
	provider.claims = {};
});

test('the allowed account signs in, and out', async ({ page, context }) => {
	await signIn(page);
	await expect(page).toHaveURL(`${origin}/`);
	await expect(page.getByText('Signed in as Pat Trainer')).toBeVisible();
	const cookies = await context.cookies();
	expect(cookies.map((c) => [c.name, c.httpOnly, c.sameSite])).toEqual([['tl_session', true, 'Lax']]);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(`${origin}/login`);
	await page.goto('/people');
	await expect(page).toHaveURL(`${origin}/login`);
});

test('a callback that this browser did not start is refused', async ({ page, context }) => {
	await page.goto('/auth/callback?code=stolen&state=guess');
	await expect(page.getByRole('alert')).toContainText('started elsewhere');
	expect(await context.cookies()).toEqual([]);
});

test('a refusal or an outage is reported plainly, and nothing private is logged', async ({ page }) => {
	provider.deny = true;
	await signIn(page);
	await expect(page.getByRole('alert')).toHaveText('Sign-in did not complete. Try again.');
	provider.deny = false;
	await signIn(page);
	await expect(page.getByText('Signed in as Pat Trainer')).toBeVisible();
	expect(log).toContain('Sign-in failed:');
	expect(log).not.toMatch(/test-secret|owner-id|someone-else|Pat Trainer|eyJ/);
});

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { testOidcEnv, testProvider } from '../testing/oidc-provider.ts';
import { world } from '../testing/world.ts';
import { beginSignIn, finishSignIn, oidcName, parseSignInRequest, resolveOidc, saveOidcName, sessionIdentity } from './oidc.ts';
import { createSession, validateSession } from './sessions.ts';

const example = testOidcEnv('https://id.example.com/tenant/v2.0');

describe('resolveOidc', () => {
	it('is off when nothing is set, and reads a full setup', () => {
		expect(resolveOidc({})).toBeNull();
		expect(resolveOidc(example)).toMatchObject({ clientId: 'test-client', userClaim: 'oid', allowedUser: 'owner-id', label: 'Example ID' });
		expect(resolveOidc({ ...example, TRAINER_LEDGER_OIDC_USER_CLAIM: '', TRAINER_LEDGER_OIDC_LABEL: '' })).toMatchObject({ userClaim: 'sub', label: 'single sign-on' });
	});

	it('refuses a partial setup, naming what is missing but no values', () => {
		const attempt = () => resolveOidc({ ...example, TRAINER_LEDGER_OIDC_ALLOWED_USER: ' ' });
		expect(attempt).toThrow('Set TRAINER_LEDGER_OIDC_ALLOWED_USER.');
		expect(attempt).not.toThrow(/test-secret|test-client/);
		expect(() => resolveOidc({ TRAINER_LEDGER_OIDC_LABEL: 'x' })).toThrow('partly configured');
	});

	it('refuses an issuer without https and claims that can change hands', () => {
		expect(() => resolveOidc(testOidcEnv('nope'))).toThrow('must be a URL');
		expect(() => resolveOidc(testOidcEnv('http://id.example.com'))).toThrow('must use https');
		expect(() => resolveOidc({ ...example, TRAINER_LEDGER_OIDC_USER_CLAIM: 'email' })).toThrow('permanent id');
	});
});

describe('sessions', () => {
	it('end when the sign-in method or the allowed account changes', () => {
		const { db } = world();
		const mine = sessionIdentity(resolveOidc(example));
		const other = sessionIdentity(resolveOidc({ ...example, TRAINER_LEDGER_OIDC_ALLOWED_USER: 'someone-else' }));
		const token = createSession(db, 0, mine);
		expect(validateSession(db, token, 1, mine)).toBe(true);
		expect(validateSession(db, token, 1, other)).toBe(false);
		expect(validateSession(db, createSession(db, 0, 'password'), 1, mine)).toBe(false);
		expect(sessionIdentity(null)).toBe('password');
	});

	it('remember the owner\'s name', () => {
		const { db } = world();
		expect(oidcName(db)).toBe('Owner');
		saveOidcName(db, 'Pat');
		saveOidcName(db, 'Pat Trainer');
		expect(oidcName(db)).toBe('Pat Trainer');
	});
});

it('reads back only a complete sign-in request', () => {
	const request = { state: 's'.repeat(43), nonce: 'n'.repeat(43), verifier: 'v'.repeat(43) };
	expect(parseSignInRequest(JSON.stringify(request))).toEqual(request);
	for (const bad of [undefined, '', '{', 'null', '{}', JSON.stringify({ ...request, nonce: '' })]) expect(parseSignInRequest(bad)).toBeNull();
});

describe('signing in', () => {
	const redirectUri = 'http://127.0.0.1:9/auth/callback';
	let provider: Awaited<ReturnType<typeof testProvider>>;
	beforeEach(async () => {
		provider = await testProvider();
	});
	afterEach(() => provider.close());

	async function signIn(change = (_callback: URL, request: { state: string; nonce: string; verifier: string }) => request) {
		const config = resolveOidc(testOidcEnv(provider.issuer))!;
		const { url, request } = await beginSignIn(config, redirectUri);
		const res = await fetch(url, { redirect: 'manual' });
		const callback = new URL(res.headers.get('location')!);
		return finishSignIn(config, callback, change(callback, request));
	}

	it('accepts the allowed account', async () => {
		expect(await signIn()).toEqual({ name: 'Pat Trainer' });
		provider.claims = { name: ' ', preferred_username: undefined };
		expect(await signIn()).toEqual({ name: 'Owner' });
	});

	it('turns away any other account, even with the same name or email', async () => {
		provider.claims = { oid: 'someone-else', email: 'owner-id', preferred_username: 'owner-id' };
		expect(await signIn()).toBeNull();
		provider.claims = { oid: undefined };
		expect(await signIn()).toBeNull();
	});

	it('rejects a forged, misdirected, expired or replayed token', async () => {
		provider.badSignature = true;
		await expect(signIn()).rejects.toThrow();
		provider.badSignature = false;
		for (const claims of [{ aud: 'another-app' }, { iss: 'https://evil.example' }, { exp: 1 }, { nonce: 'other' }]) {
			provider.claims = claims;
			await expect(signIn(), JSON.stringify(claims)).rejects.toThrow();
		}
	});

	it('rejects a changed state, a wrong verifier and a refusal', async () => {
		await expect(signIn((_c, r) => ({ ...r, state: 'x'.repeat(43) }))).rejects.toThrow();
		await expect(signIn((_c, r) => ({ ...r, verifier: 'x'.repeat(43) }))).rejects.toThrow();
		provider.deny = true;
		await expect(signIn()).rejects.toThrow();
	});

	it('works again after the provider was unreachable', async () => {
		const config = resolveOidc(testOidcEnv(provider.issuer))!;
		provider.down = true;
		await expect(beginSignIn(config, redirectUri)).rejects.toThrow();
		provider.down = false;
		await new Promise((r) => setTimeout(r, 0));
		expect((await beginSignIn(config, redirectUri)).url.origin).toBe(provider.issuer);
	});
});

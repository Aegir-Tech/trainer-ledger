import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import * as client from 'openid-client';

/** An OpenID Connect provider and the one account it may sign in. Set by the server's environment only. */
export interface OidcConfig {
	issuer: URL;
	clientId: string;
	clientSecret: string;
	/** The ID token claim that identifies the owner, and the value it must have. */
	userClaim: string;
	allowedUser: string;
	/** Shown on the sign-in button. */
	label: string;
}

const PREFIX = 'TRAINER_LEDGER_OIDC_';
const REQUIRED = ['ISSUER', 'CLIENT_ID', 'CLIENT_SECRET', 'ALLOWED_USER'];
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);
/** Claims a person can often change or that can be reassigned, so they must not decide who gets in. */
const UNSAFE_CLAIMS = new Set(['email', 'preferred_username', 'upn', 'unique_name', 'name', 'nickname', 'given_name', 'family_name']);

/**
 * The provider settings, or null when none are set and the app uses its own password. A partial or unsafe
 * setup is an error, never a quiet return to the password. Messages name variables, not their values.
 */
export function resolveOidc(env: Record<string, string | undefined>): OidcConfig | null {
	const value = (name: string) => env[PREFIX + name]?.trim() ?? '';
	if (![...REQUIRED, 'USER_CLAIM', 'LABEL'].some((name) => value(name))) return null;
	const missing = REQUIRED.filter((name) => !value(name));
	if (missing.length) throw new Error(`Sign-in is only partly configured. Set ${missing.map((m) => PREFIX + m).join(', ')}.`);
	if (!URL.canParse(value('ISSUER'))) throw new Error(`${PREFIX}ISSUER must be a URL.`);
	const issuer = new URL(value('ISSUER'));
	if (issuer.protocol !== 'https:' && !isLoopback(issuer)) throw new Error(`${PREFIX}ISSUER must use https.`);
	const userClaim = value('USER_CLAIM') || 'sub';
	if (UNSAFE_CLAIMS.has(userClaim)) throw new Error(`${PREFIX}USER_CLAIM must be a permanent id such as sub or oid, not a name or email.`);
	return {
		issuer,
		clientId: value('CLIENT_ID'),
		clientSecret: value('CLIENT_SECRET'),
		userClaim,
		allowedUser: value('ALLOWED_USER'),
		label: value('LABEL') || 'single sign-on'
	};
}

const isLoopback = (url: URL) => url.protocol === 'http:' && LOOPBACK.has(url.hostname);

/** Ties sessions to how they were opened, so changing the provider or the allowed account signs everyone out. */
export const sessionIdentity = (config: OidcConfig | null): string =>
	config
		? createHash('sha256').update(JSON.stringify([config.issuer.href, config.clientId, config.userClaim, config.allowedUser])).digest('hex')
		: 'password';

/** What the browser holds between leaving for the provider and coming back. */
export interface SignInRequest {
	state: string;
	nonce: string;
	verifier: string;
}

export function parseSignInRequest(raw: string | undefined): SignInRequest | null {
	try {
		const v = JSON.parse(raw ?? '');
		return [v?.state, v?.nonce, v?.verifier].every((x) => typeof x === 'string' && x.length >= 32) ? { state: v.state, nonce: v.nonce, verifier: v.verifier } : null;
	} catch {
		return null;
	}
}

const discovered = new WeakMap<OidcConfig, Promise<client.Configuration>>();

/** The provider's published endpoints and keys, fetched once; a failed attempt is retried next time. */
function provider(config: OidcConfig): Promise<client.Configuration> {
	let found = discovered.get(config);
	if (!found) {
		const execute = [client.enableNonRepudiationChecks, ...(isLoopback(config.issuer) ? [client.allowInsecureRequests] : [])];
		found = client.discovery(config.issuer, config.clientId, config.clientSecret, undefined, { execute, timeout: 10 });
		discovered.set(config, found);
		found.catch(() => discovered.delete(config));
	}
	return found;
}

/** Where to send the browser, and what to remember until it returns. */
export async function beginSignIn(config: OidcConfig, redirectUri: string): Promise<{ url: URL; request: SignInRequest }> {
	const server = await provider(config);
	const request = { state: client.randomState(), nonce: client.randomNonce(), verifier: client.randomPKCECodeVerifier() };
	const url = client.buildAuthorizationUrl(server, {
		redirect_uri: redirectUri,
		scope: 'openid profile',
		state: request.state,
		nonce: request.nonce,
		code_challenge: await client.calculatePKCECodeChallenge(request.verifier),
		code_challenge_method: 'S256'
	});
	return { url, request };
}

/**
 * Exchanges the returned code and checks the ID token (signature, issuer, audience, expiry, nonce).
 * Returns the owner's display name, or null when the account is not the allowed one.
 */
export async function finishSignIn(config: OidcConfig, callback: URL, request: SignInRequest): Promise<{ name: string } | null> {
	const tokens = await client.authorizationCodeGrant(await provider(config), callback, {
		expectedState: request.state,
		expectedNonce: request.nonce,
		pkceCodeVerifier: request.verifier,
		idTokenExpected: true
	});
	const claims = tokens.claims()!;
	if (claims[config.userClaim] !== config.allowedUser) return null;
	const name = [claims.name, claims.preferred_username].find((n) => typeof n === 'string' && n.trim()) as string | undefined;
	return { name: (name ?? 'Owner').trim().slice(0, 64) };
}

const NAME_KEY = 'oidc_owner_name';

/** Remembers the signed-in owner's name, which is recorded against the changes they make. */
export function saveOidcName(db: DatabaseSync, name: string): void {
	db.prepare(
		"INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"
	).run(NAME_KEY, name);
}

export function oidcName(db: DatabaseSync): string {
	const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(NAME_KEY) as { value: string } | undefined;
	return row?.value ?? 'Owner';
}

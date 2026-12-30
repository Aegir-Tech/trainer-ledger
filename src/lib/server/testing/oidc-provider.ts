import { createHash, createSign, generateKeyPairSync } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');

/** A small OpenID Connect provider on localhost for tests. `claims` overrides what the next ID token says. */
export async function testProvider() {
	const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
	const codes = new Map<string, { nonce: string; challenge: string; redirectUri: string }>();
	const provider = { issuer: '', claims: {} as Record<string, unknown>, badSignature: false, deny: false, down: false, close: () => {} };

	const server = createServer(async (req, res) => {
		const url = new URL(req.url!, provider.issuer);
		const json = (body: object, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
		if (provider.down) return json({ error: 'server_error' }, 503);
		if (url.pathname === '/.well-known/openid-configuration') {
			return json({
				issuer: provider.issuer,
				authorization_endpoint: `${provider.issuer}/authorize`,
				token_endpoint: `${provider.issuer}/token`,
				jwks_uri: `${provider.issuer}/keys`,
				response_types_supported: ['code'],
				subject_types_supported: ['pairwise'],
				id_token_signing_alg_values_supported: ['RS256']
			});
		}
		if (url.pathname === '/keys') return json({ keys: [{ ...keys.publicKey.export({ format: 'jwk' }), kid: 'k', alg: 'RS256', use: 'sig' }] });
		if (url.pathname === '/authorize') {
			const q = url.searchParams;
			const back = new URL(q.get('redirect_uri')!);
			back.searchParams.set('state', q.get('state')!);
			if (provider.deny) back.searchParams.set('error', 'access_denied');
			else {
				const code = `code-${codes.size}`;
				codes.set(code, { nonce: q.get('nonce')!, challenge: q.get('code_challenge')!, redirectUri: q.get('redirect_uri')! });
				back.searchParams.set('code', code);
			}
			return res.writeHead(302, { Location: back.href }).end();
		}
		let body = '';
		for await (const chunk of req) body += chunk;
		const form = new URLSearchParams(body);
		const grant = codes.get(form.get('code') ?? '');
		codes.delete(form.get('code') ?? '');
		const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
		if (!grant || grant.challenge !== challenge || grant.redirectUri !== form.get('redirect_uri') || form.get('client_secret') !== 'test-secret') {
			return json({ error: 'invalid_grant' }, 400);
		}
		const now = Math.floor(Date.now() / 1000);
		const claims = { iss: provider.issuer, aud: 'test-client', sub: 'pairwise', oid: 'owner-id', name: 'Pat Trainer', nonce: grant.nonce, iat: now, exp: now + 300, ...provider.claims };
		const signed = `${b64({ alg: 'RS256', kid: 'k' })}.${b64(claims)}`;
		const signature = createSign('RSA-SHA256').update(signed).sign((provider.badSignature ? other : keys).privateKey, 'base64url');
		return json({ access_token: 'x', token_type: 'Bearer', expires_in: 300, id_token: `${signed}.${signature}` });
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	provider.issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	provider.close = () => {
		server.closeAllConnections();
		server.close();
	};
	return provider;
}

/** Server settings that trust the test provider and its one allowed account. */
export const testOidcEnv = (issuer: string) => ({
	TRAINER_LEDGER_OIDC_ISSUER: issuer,
	TRAINER_LEDGER_OIDC_CLIENT_ID: 'test-client',
	TRAINER_LEDGER_OIDC_CLIENT_SECRET: 'test-secret',
	TRAINER_LEDGER_OIDC_USER_CLAIM: 'oid',
	TRAINER_LEDGER_OIDC_ALLOWED_USER: 'owner-id',
	TRAINER_LEDGER_OIDC_LABEL: 'Example ID'
});

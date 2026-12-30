import { redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { SIGN_IN_COOKIE, clearSignInCookie, setSessionCookie } from '#lib/server/auth/cookie.ts';
import { finishSignIn, parseSignInRequest, saveOidcName, sessionIdentity } from '#lib/server/auth/oidc.ts';
import { createSession } from '#lib/server/auth/sessions.ts';
import type { RequestHandler } from './$types';

/** Where the sign-in provider sends the browser back. Each request is used once, whatever the outcome. */
export const GET: RequestHandler = async ({ url, cookies, setHeaders }) => {
	setHeaders({ 'Cache-Control': 'no-store' });
	const { db, oidc } = app();
	const request = parseSignInRequest(cookies.get(SIGN_IN_COOKIE));
	clearSignInCookie(cookies);
	if (!oidc) redirect(303, '/login');
	if (!request) redirect(303, '/login?problem=expired');
	let owner: { name: string } | null;
	try {
		owner = await finishSignIn(oidc, url, request);
	} catch (err) {
		// The code only: messages and causes can carry tokens or account details.
		console.error(`Sign-in failed: ${(err as { code?: string }).code ?? 'unknown error'}`);
		redirect(303, '/login?problem=failed');
	}
	if (!owner) redirect(303, '/login?problem=denied');
	saveOidcName(db, owner.name);
	setSessionCookie(cookies, createSession(db, Date.now(), sessionIdentity(oidc)));
	redirect(303, '/');
};

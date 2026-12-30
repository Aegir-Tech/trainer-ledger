import type { Cookies } from '@sveltejs/kit';
import { ABSOLUTE_MS, SESSION_COOKIE } from './sessions.ts';

/** HttpOnly, SameSite=Lax; SvelteKit marks it Secure everywhere except plain-HTTP localhost. */
export function setSessionCookie(cookies: Cookies, token: string): void {
	cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: ABSOLUTE_MS / 1000 });
}

export const SIGN_IN_COOKIE = 'tl_sign_in';
const SIGN_IN_PATH = '/auth/callback';

/** Held only while the browser visits the sign-in provider, and sent only to the callback. */
export function setSignInCookie(cookies: Cookies, value: string): void {
	cookies.set(SIGN_IN_COOKIE, value, { path: SIGN_IN_PATH, httpOnly: true, sameSite: 'lax', maxAge: 600 });
}

export function clearSignInCookie(cookies: Cookies): void {
	cookies.delete(SIGN_IN_COOKIE, { path: SIGN_IN_PATH });
}

export function clearSessionCookie(cookies: Cookies): void {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

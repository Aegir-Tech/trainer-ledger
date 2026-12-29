import type { Cookies } from '@sveltejs/kit';
import { ABSOLUTE_MS, SESSION_COOKIE } from './sessions.ts';

/** HttpOnly, SameSite=Lax; SvelteKit marks it Secure everywhere except plain-HTTP localhost. */
export function setSessionCookie(cookies: Cookies, token: string): void {
	cookies.set(SESSION_COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: ABSOLUTE_MS / 1000 });
}

export function clearSessionCookie(cookies: Cookies): void {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

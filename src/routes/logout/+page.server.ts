import { redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { clearSessionCookie } from '#lib/server/auth/cookie.ts';
import { SESSION_COOKIE, deleteSession } from '#lib/server/auth/sessions.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: ({ cookies }) => {
		const token = cookies.get(SESSION_COOKIE);
		if (token) deleteSession(app().db, token);
		clearSessionCookie(cookies);
		redirect(303, '/login');
	}
};

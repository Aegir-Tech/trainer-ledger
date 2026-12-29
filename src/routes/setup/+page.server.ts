import { fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { setSessionCookie } from '#lib/server/auth/cookie.ts';
import { createOwner } from '#lib/server/auth/owner.ts';
import { passwordProblem } from '#lib/server/auth/password.ts';
import { createSession } from '#lib/server/auth/sessions.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: async ({ request, cookies }) => {
		const data = await request.formData();
		const username = String(data.get('username') ?? '');
		const password = String(data.get('password') ?? '');
		const confirm = String(data.get('confirm') ?? '');

		const problem = passwordProblem(password) ?? (password !== confirm ? 'The passwords do not match.' : null);
		if (problem) return fail(400, { username, error: problem });

		try {
			await createOwner(app().db, username, password);
		} catch (err) {
			return fail(400, { username, error: (err as Error).message });
		}
		setSessionCookie(cookies, createSession(app().db, Date.now()));
		redirect(303, '/');
	}
};

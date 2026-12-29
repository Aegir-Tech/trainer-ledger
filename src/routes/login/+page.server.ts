import { fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { setSessionCookie } from '#lib/server/auth/cookie.ts';
import { authenticate } from '#lib/server/auth/owner.ts';
import { createSession } from '#lib/server/auth/sessions.ts';
import { LoginThrottle } from '#lib/server/auth/throttle.ts';
import type { Actions } from './$types';

const throttle = new LoginThrottle();

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		const data = await request.formData();
		const username = String(data.get('username') ?? '');
		const password = String(data.get('password') ?? '');
		const client = getClientAddress();
		const now = Date.now();

		const wait = throttle.blockedFor(client, now);
		if (wait > 0) {
			return fail(429, { username, error: `Too many attempts. Try again in ${Math.ceil(wait / 60_000)} minutes.` });
		}
		if (!(await authenticate(app().db, username, password))) {
			throttle.fail(client, now);
			return fail(400, { username, error: 'Wrong username or password.' });
		}
		throttle.succeed(client);
		setSessionCookie(cookies, createSession(app().db, now));
		redirect(303, '/');
	}
};

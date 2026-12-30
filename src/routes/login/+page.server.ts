import { error, fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { setSessionCookie, setSignInCookie } from '#lib/server/auth/cookie.ts';
import { CALLBACK } from '#lib/server/auth/guard.ts';
import { beginSignIn } from '#lib/server/auth/oidc.ts';
import { authenticate } from '#lib/server/auth/owner.ts';
import { createSession } from '#lib/server/auth/sessions.ts';
import { LoginThrottle } from '#lib/server/auth/throttle.ts';
import type { Actions, PageServerLoad } from './$types';

const throttle = new LoginThrottle();

const PROBLEMS: Record<string, string> = {
	denied: 'That account cannot use this app.',
	expired: 'The sign-in took too long or was started elsewhere. Try again.',
	failed: 'Sign-in did not complete. Try again.'
};

export const load: PageServerLoad = ({ url }) => {
	const problem = url.searchParams.get('problem') ?? '';
	return { provider: app().oidc?.label ?? null, problem: Object.hasOwn(PROBLEMS, problem) ? PROBLEMS[problem] : null };
};

export const actions: Actions = {
	provider: async ({ url, cookies }) => {
		const { oidc } = app();
		if (!oidc) error(404, 'Not found');
		let destination: URL;
		try {
			const started = await beginSignIn(oidc, url.origin + CALLBACK);
			setSignInCookie(cookies, JSON.stringify(started.request));
			destination = started.url;
		} catch (err) {
			console.error(`Sign-in could not start: ${(err as { code?: string }).code ?? 'unknown error'}`);
			return fail(502, { username: '', error: 'The sign-in service could not be reached. Try again.' });
		}
		redirect(303, destination, { external: [destination.origin] });
	},

	password: async ({ request, cookies, getClientAddress }) => {
		// With a provider set up, the password never opens the app.
		if (app().oidc) error(404, 'Not found');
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

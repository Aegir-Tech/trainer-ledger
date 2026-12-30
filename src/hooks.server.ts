import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { app } from '#lib/server/context.ts';
import { guard, isAudience } from '#lib/server/auth/guard.ts';
import { oidcName, sessionIdentity } from '#lib/server/auth/oidc.ts';
import { hasOwner, ownerName } from '#lib/server/auth/owner.ts';
import { SESSION_COOKIE, validateSession } from '#lib/server/auth/sessions.ts';

export const handle: Handle = async ({ event, resolve }) => {
	const { db: database, oidc } = app();
	const token = event.cookies.get(SESSION_COOKIE) ?? '';
	const authenticated = validateSession(database, token, Date.now(), sessionIdentity(oidc));
	// An audience display never learns who is signed in, even in the trainer's own browser.
	event.locals.owner = authenticated && !isAudience(event.url.pathname) ? (oidc ? oidcName(database) : ownerName(database)) : null;

	const target = guard({ pathname: event.url.pathname, hasOwner: hasOwner(database), authenticated, provider: oidc !== null });
	if (target) redirect(303, target);

	const response = await resolve(event);
	if (!response.headers.has('X-Frame-Options')) response.headers.set('X-Frame-Options', 'DENY');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'same-origin');
	return response;
};

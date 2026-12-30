import { json } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { displaySession } from '#lib/server/presentations/displays.ts';
import { audienceView, getSession } from '#lib/server/presentations/sessions.ts';
import type { RequestHandler } from './$types';

/** What an audience display polls. Unknown, expired and revoked links all get the same answer. */
export const GET: RequestHandler = ({ params }) => {
	const headers = { 'Cache-Control': 'no-store' };
	const { db } = app();
	const id = displaySession(db, params.token, new Date());
	if (!id) return json({ state: 'ended' }, { status: 404, headers });
	return json(audienceView(db, getSession(db, id)!), { headers });
};

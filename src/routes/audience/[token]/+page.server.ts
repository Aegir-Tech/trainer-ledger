import { error } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { displaySession } from '#lib/server/presentations/displays.ts';
import { audienceView, getSession } from '#lib/server/presentations/sessions.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, setHeaders }) => {
	setHeaders({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
	const { db } = app();
	const id = displaySession(db, params.token, new Date()) ?? error(404, 'This display link is not active');
	return { view: audienceView(db, getSession(db, id)!) };
};

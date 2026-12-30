import { error, fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { PresentationError, audienceView, finishSession, getSession, moveSession, sessionContent, slidesOf } from '#lib/server/presentations/sessions.ts';
import type { Actions, PageServerLoad } from './$types';

const load404 = (id: string) => getSession(app().db, id) ?? error(404, 'Presentation not found');

/** Everyone sees this page, so it gets the audience's view and the controls' state: never notes, names or records. */
export const load: PageServerLoad = ({ params }) => {
	const { db } = app();
	const session = load404(params.id);
	if (session.endedAt) return { id: session.id, view: { state: 'ended' as const }, controls: null };
	const slides = slidesOf(sessionContent(db, session)).map((x) => x.slide);
	const at = slides.findIndex((s) => s.id === session.audienceSlide);
	return {
		id: session.id,
		view: audienceView(db, session),
		controls: {
			slide: session.audienceSlide,
			previous: slides[at - 1]?.id ?? null,
			next: slides[at + 1]?.id ?? null,
			number: at + 1,
			total: slides.length,
			hasTakeaway: slides[at].takeaways.length > 0,
			revealed: session.revealed,
			paused: session.paused
		}
	};
};

export const actions: Actions = {
	/** Always moves both positions, so a slide the trainer looked ahead to cannot leave this screen behind. */
	move: async ({ params, request }) => {
		load404(params.id);
		const data = await request.formData();
		const flag = (key: string) => (data.has(key) ? data.get(key) === 'true' : undefined);
		try {
			moveSession(app().db, params.id, { slide: String(data.get('slide') ?? ''), revealed: flag('revealed'), paused: flag('paused'), follow: true });
		} catch (err) {
			if (err instanceof PresentationError) return fail(400, { error: err.message });
			throw err;
		}
	},

	/** Only navigates, so nothing on this screen says that something is not marked, or for whom. */
	end: ({ params }) => {
		load404(params.id);
		redirect(303, finishSession(app().db, params.id, new Date()) ? `/presentations/${params.id}/screen` : `/presentations/${params.id}#attendance`);
	}
};

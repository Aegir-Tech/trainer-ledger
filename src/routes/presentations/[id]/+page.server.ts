import { error, fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { listEnrollments } from '#lib/server/courses/enrollments.ts';
import { SERIES } from '#lib/server/presentations/content.ts';
import { coveredSlides, markCovered, sessionCoverage, stillToMark, undoCovered } from '#lib/server/presentations/coverage.ts';
import { DISPLAY_HOURS, activeDisplays, createDisplay, revokeDisplays } from '#lib/server/presentations/displays.ts';
import { PresentationError, addAttendees, attendees, endSession, finishSession, getSession, moveSession, sessionContent } from '#lib/server/presentations/sessions.ts';
import { localDate } from '#lib/server/standards/dates.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

const load404 = (id: string) => getSession(app().db, id) ?? error(404, 'Presentation not found');

export const load: PageServerLoad = ({ params }) => {
	const { db } = app();
	const session = load404(params.id);
	const people = attendees(db, session.id);
	const topics = sessionContent(db, session);
	const names = new Map(people.map((p) => [p.id, p.fullName]));
	const titles = new Map(topics.flatMap((t) => t.slides.map((s) => [s.id, `${t.title}: ${s.title}`])));
	const attending = new Set(people.map((p) => p.id));
	return {
		session: { ...session, title: SERIES[session.series], trackLabel: TRACK_LABELS[session.track] },
		topics,
		people: people.map((p) => ({ id: p.id, name: p.fullName, covered: [...coveredSlides(db, p.id).keys()] })),
		unmarked: session.endedAt ? [] : stillToMark(db, session),
		joinable: session.endedAt
			? []
			: listEnrollments(db, { track: session.track })
					.filter((e) => (e.status === 'preparing' || e.status === 'in_training') && !attending.has(e.id))
					.map((e) => ({ id: e.id, name: e.fullName })),
		history: sessionCoverage(db, session.id)
			.reverse()
			.map((r) => ({
				id: r.id,
				name: names.get(r.enrollmentId) ?? '',
				enrollmentId: r.enrollmentId,
				slideId: r.slideId,
				slide: titles.get(r.slideId) ?? r.slideId,
				covered: r.state === 'covered',
				coveredOn: r.coveredOn,
				notes: r.notes,
				reason: r.reason,
				recordedBy: r.recordedBy
			})),
		displays: activeDisplays(db, session.id, new Date()),
		displayHours: DISPLAY_HOURS
	};
};

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

/** Runs a change and turns a problem the trainer can fix into a message on the page. */
function attempt<T>(change: () => T) {
	try {
		return change();
	} catch (err) {
		if (err instanceof PresentationError) return fail(400, { error: err.message });
		throw err;
	}
}

export const actions: Actions = {
	move: async ({ params, request }) => {
		load404(params.id);
		const data = await request.formData();
		const flag = (key: string) => (data.has(key) ? data.get(key) === 'true' : undefined);
		const id = (key: string) => (data.has(key) ? text(data, key) : undefined);
		return attempt(() => {
			moveSession(app().db, params.id, { slide: id('slide'), show: id('show'), revealed: flag('revealed'), paused: flag('paused'), follow: flag('follow') });
			return { moved: true };
		});
	},

	cover: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		const enrollmentIds = data.getAll('present').map(String);
		return attempt(() => {
			markCovered(
				app().db,
				params.id,
				{
					topicId: text(data, 'topicId'),
					slideId: data.get('scope') === 'topic' ? undefined : text(data, 'slideId'),
					enrollmentIds,
					notes: Object.fromEntries(enrollmentIds.map((id) => [id, text(data, `note-${id}`)]))
				},
				locals.owner!,
				new Date(),
				localDate(new Date())
			);
			return { message: 'Marked covered.' };
		});
	},

	undo: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		return attempt(() => {
			undoCovered(
				app().db,
				params.id,
				{ topicId: text(data, 'topicId'), enrollmentId: text(data, 'enrollmentId'), reason: text(data, 'reason') },
				locals.owner!,
				new Date(),
				localDate(new Date())
			);
			return { message: 'Correction recorded.' };
		});
	},

	join: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		return attempt(() => {
			addAttendees(app().db, params.id, data.getAll('attendee').map(String), locals.owner!, new Date());
			return { message: 'Added.' };
		});
	},

	openDisplay: ({ params }) => {
		if (load404(params.id).endedAt) return fail(400, { error: 'This presentation has ended.' });
		redirect(303, `/audience/${createDisplay(app().db, params.id, new Date())}`);
	},

	linkDisplay: ({ params }) => {
		if (load404(params.id).endedAt) return fail(400, { error: 'This presentation has ended.' });
		return { displayPath: `/audience/${createDisplay(app().db, params.id, new Date())}` };
	},

	revokeDisplays: ({ params }) => {
		load404(params.id);
		revokeDisplays(app().db, params.id, new Date());
		return { message: 'Audience displays disconnected.' };
	},

	/** "End presentation" on the last slide: the attendance part comes first while anyone still has a topic to mark. */
	finish: ({ params }) => {
		load404(params.id);
		if (!finishSession(app().db, params.id, new Date())) redirect(303, `/presentations/${params.id}#attendance`);
		return { message: 'Presentation ended.' };
	},

	/** Ends it whatever is marked. */
	end: ({ params }) => {
		// Ended in another window: succeed, so that this page catches up.
		if (load404(params.id).endedAt) return { message: 'This presentation had already ended.' };
		return attempt(() => {
			endSession(app().db, params.id, new Date());
			return { message: 'Presentation ended.' };
		});
	}
};

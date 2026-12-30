import { fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { getEnrollment, listEnrollments } from '#lib/server/courses/enrollments.ts';
import { SERIES, resolveSeries, type Series } from '#lib/server/presentations/content.ts';
import { enrollmentProgress } from '#lib/server/presentations/coverage.ts';
import { PresentationError, listSessions, startSession } from '#lib/server/presentations/sessions.ts';
import { getSettings } from '#lib/server/settings.ts';
import { TRACKS, TRACK_LABELS, isTrack } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const { db, presentations, topicErrors } = app();
	const enrollments = [...listEnrollments(db, { status: 'preparing' }), ...listEnrollments(db, { status: 'in_training' })];
	const chosen = getEnrollment(db, url.searchParams.get('course') ?? '');
	// One choice per series and track that has something to present.
	const choices = TRACKS.flatMap((track) =>
		(Object.keys(SERIES) as Series[]).flatMap((series) => {
			const topics = resolveSeries(presentations.topics, series, track);
			return topics.length ? [{ value: `${track}/${series}`, track, series, label: SERIES[series], trackLabel: TRACK_LABELS[track], topics: topics.length }] : [];
		})
	);
	return {
		choices,
		tracks: TRACKS.filter((t) => choices.some((c) => c.track === t)).map((value) => ({ value, label: TRACK_LABELS[value] })),
		selected: chosen ? { course: chosen.id, track: chosen.track } : null,
		people: enrollments
			.map((e) => ({
				id: e.id,
				name: e.fullName,
				track: e.track,
				progress: Object.fromEntries(enrollmentProgress(db, presentations.topics, e).map((s) => [s.series, `${s.complete} of ${s.topics.length} covered`]))
			}))
			.sort((a, b) => a.name.localeCompare(b.name)),
		sessions: listSessions(db).map((s) => ({
			id: s.id,
			title: SERIES[s.series],
			track: TRACK_LABELS[s.track],
			startedAt: s.startedAt,
			endedAt: s.endedAt,
			presenter: s.presenter,
			attendees: s.attendees
		})),
		contentProblems: topicErrors.length + presentations.files.filter((f) => f.problems.length).length,
		toReview: presentations.files.flatMap((f) => f.customizations).filter((c) => c.state !== 'current' && c.state !== 'added').length
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = await request.formData();
		const [track, series] = String(data.get('presentation') ?? '').split('/');
		if (!isTrack(track)) return fail(400, { error: 'Choose a presentation.' });
		const { db, presentations } = app();
		const { trainerName, trainerMember } = getSettings(db);
		let id: string;
		try {
			id = startSession(
				db,
				presentations.topics,
				{ series: series ?? '', track, enrollmentIds: data.getAll('attendee').map(String) },
				{ user: locals.owner!, trainerName, trainerMember },
				new Date()
			);
		} catch (err) {
			if (err instanceof PresentationError) return fail(400, { error: err.message });
			throw err;
		}
		redirect(303, `/presentations/${id}${data.get('mode') === 'single' ? '/screen' : ''}`);
	}
};

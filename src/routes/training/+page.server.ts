import { app } from '#lib/server/context.ts';
import { getEnrollment, listEnrollments } from '#lib/server/courses/enrollments.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import { KINDS, STATES, getEntry, listEntries } from '#lib/server/training/log.ts';
import { listItem } from '#lib/server/training/view.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const { db } = app();
	const filter = { course: url.searchParams.get('course') ?? '', state: url.searchParams.get('state') ?? '', kind: url.searchParams.get('kind') ?? '' };
	const entries = listEntries(db, { enrollmentId: filter.course, state: filter.state, kind: filter.kind });
	const added = Number(url.searchParams.get('added')) || 0;
	const last = getEntry(db, url.searchParams.get('last') ?? '');
	const course = getEnrollment(db, filter.course);
	return {
		filter,
		course: course ? { id: course.id, name: course.fullName, track: TRACK_LABELS[course.track], open: course.status === 'preparing' || course.status === 'in_training' } : null,
		// Removed records are shown only when asked for.
		entries: entries.filter((e) => filter.state || e.state !== 'void').map(listItem),
		waiting: listEntries(db, { enrollmentId: filter.course, state: 'pending' }).length,
		added,
		nextPart: last?.kind === 'session' ? last.entryId : null,
		done: url.searchParams.get('done'),
		courses: listEnrollments(db).map((e) => ({ value: e.id, label: `${e.fullName}, ${TRACK_LABELS[e.track]}` })),
		states: Object.entries(STATES).map(([value, label]) => ({ value, label })),
		kinds: Object.entries(KINDS).map(([value, label]) => ({ value, label }))
	};
};

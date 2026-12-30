import { app } from '#lib/server/context.ts';
import { ENROLLMENT_STATUSES, listEnrollments } from '#lib/server/courses/enrollments.ts';
import { listPeople } from '#lib/server/people/people.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const { db } = app();
	const q = url.searchParams.get('q') ?? '';
	const courses = Map.groupBy(listEnrollments(db), (e) => e.personId);
	return {
		q,
		people: listPeople(db, { q }).map((p) => ({
			id: p.id,
			name: p.fullName,
			email: p.email,
			memberNumber: p.memberNumber,
			courses: (courses.get(p.id) ?? [])
				.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt))
				.map((e) => ({ id: e.id, track: TRACK_LABELS[e.track], status: ENROLLMENT_STATUSES[e.status], open: e.status === 'preparing' || e.status === 'in_training' }))
		}))
	};
};

import { fail, redirect } from '@sveltejs/kit';
import { app, packByKey, packChoices } from '#lib/server/context.ts';
import { createEnrollment } from '#lib/server/courses/enrollments.ts';
import { areaText } from '#lib/server/forms.ts';
import { PersonError, createPerson } from '#lib/server/people/people.ts';
import { TRACK_LABELS, isTrack } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	tracks: Object.entries(TRACK_LABELS).map(([value, label]) => ({ value, label })),
	packs: packChoices()
});

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const form = await request.formData();
		const data = Object.fromEntries(form) as Record<string, string>;
		const values = {
			fullName: data.fullName ?? '',
			email: data.email ?? '',
			phone: data.phone ?? '',
			memberNumber: data.memberNumber ?? '',
			notes: areaText(form, 'notes')
		};
		const track = data.track ?? '';
		const echo = { ...values, track, pack: data.pack };
		// Check the optional first course before saving anything, so a bad choice creates no person.
		const pack = track ? packByKey(data.pack ?? '') : undefined;
		if (track && !isTrack(track)) return fail(400, { ...echo, error: 'Choose a course or "Not yet".' });
		if (track && !pack) return fail(400, { ...echo, error: 'Choose the standards pack that applies.' });
		let personId: string;
		try {
			personId = createPerson(app().db, values, new Date()).id;
		} catch (err) {
			if (err instanceof PersonError) return fail(400, { ...echo, error: err.message });
			throw err;
		}
		if (!pack) redirect(303, `/people/${personId}`);
		const enrollment = createEnrollment(app().db, pack, personId, track, locals.owner!, new Date());
		redirect(303, `/courses/${enrollment.id}`);
	}
};

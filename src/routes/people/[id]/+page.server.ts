import { error, fail, redirect } from '@sveltejs/kit';
import { app, findPack, packByKey, packChoices } from '#lib/server/context.ts';
import { ENROLLMENT_STATUSES, EnrollmentError, createEnrollment, listEnrollments } from '#lib/server/courses/enrollments.ts';
import { personDocuments } from '#lib/server/courses/proof.ts';
import { enrollmentView } from '#lib/server/courses/view.ts';
import { documentTypeChoices } from '#lib/server/documents/listing.ts';
import { uploadForPerson } from '#lib/server/documents/upload.ts';
import { PersonError, getPerson, updatePerson } from '#lib/server/people/people.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';
import { areaText } from '#lib/server/forms.ts';

const person404 = (id: string) => getPerson(app().db, id) ?? error(404, 'Person not found');

export const load: PageServerLoad = ({ params }) => {
	const { db } = app();
	const person = person404(params.id);
	return {
		person,
		courses: listEnrollments(db, { personId: person.id }).map((e) => {
			const view = enrollmentView(db, e, findPack);
			return {
				id: e.id,
				track: TRACK_LABELS[e.track],
				status: ENROLLMENT_STATUSES[e.status],
				open: e.status === 'preparing' || e.status === 'in_training',
				startedAt: e.createdAt,
				outstanding: 'summary' in view ? view.summary.outstanding : null
			};
		}),
		documents: personDocuments(db, person.id, findPack),
		documentTypes: documentTypeChoices(),
		tracks: Object.entries(TRACK_LABELS).map(([value, label]) => ({ value, label })),
		packs: packChoices()
	};
};

export const actions: Actions = {
	update: async ({ params, request }) => {
		person404(params.id);
		const form = await request.formData();
		const data = Object.fromEntries(form) as Record<string, string>;
		const details = { fullName: data.fullName ?? '', email: data.email ?? '', phone: data.phone ?? '', memberNumber: data.memberNumber ?? '', notes: areaText(form, 'notes') };
		try {
			updatePerson(app().db, params.id, details, new Date());
		} catch (err) {
			if (err instanceof PersonError) return fail(400, { detailsError: err.message, details });
			throw err;
		}
		return { detailsSaved: true };
	},

	enroll: async ({ params, request, locals }) => {
		person404(params.id);
		const data = await request.formData();
		const enroll = { track: String(data.get('track') ?? ''), pack: String(data.get('pack') ?? '') };
		const pack = packByKey(enroll.pack);
		if (!pack) return fail(400, { enrollError: 'Choose the standards pack that applies.', enroll });
		let id: string;
		try {
			id = createEnrollment(app().db, pack, params.id, enroll.track, locals.owner!, new Date()).id;
		} catch (err) {
			if (err instanceof EnrollmentError) return fail(400, { enrollError: err.message, enroll });
			throw err;
		}
		redirect(303, `/courses/${id}`);
	},

	upload: async ({ params, request, locals }) => {
		person404(params.id);
		const result = await uploadForPerson(app().db, app().docsDir, await request.formData(), params.id, locals.owner!, new Date());
		return 'uploadError' in result ? fail(400, result) : result;
	}
};

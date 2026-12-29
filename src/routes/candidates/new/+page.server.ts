import { fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { CandidateError, createCandidate } from '#lib/server/candidates/candidates.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

const packKey = (p: { id: string; version: string }) => `${p.id}@${p.version}`;

export const load: PageServerLoad = () => ({
	tracks: Object.entries(TRACK_LABELS).map(([value, label]) => ({ value, label })),
	packs: app().packs.map((p) => ({ key: packKey(p), title: p.title, effectiveDate: p.effectiveDate, draft: p.review.status === 'draft' }))
});

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = Object.fromEntries(await request.formData()) as Record<string, string>;
		const values = {
			fullName: data.fullName ?? '',
			email: data.email ?? '',
			phone: data.phone ?? '',
			memberNumber: data.memberNumber ?? '',
			track: data.track ?? '',
			notes: data.notes ?? ''
		};
		const pack = app().packs.find((p) => packKey(p) === data.pack);
		if (!pack) return fail(400, { ...values, pack: data.pack, error: 'Choose the standards pack that applies.' });
		let id: string;
		try {
			id = createCandidate(app().db, pack, values, locals.owner!, new Date()).id;
		} catch (err) {
			if (err instanceof CandidateError) return fail(400, { ...values, pack: data.pack, error: err.message });
			throw err;
		}
		redirect(303, `/candidates/${id}`);
	}
};

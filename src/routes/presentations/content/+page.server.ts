import { fail } from '@sveltejs/kit';
import { app, reloadPresentations } from '#lib/server/context.ts';
import { SERIES } from '#lib/server/presentations/content.ts';
import { CustomContentError, OVERRIDES, keepCustomization, useDefault } from '#lib/server/presentations/custom.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { presentations, bundledTopics, topicErrors, customDir } = app();
	const slideTitles = new Map(bundledTopics.flatMap((t) => t.slides.map((s) => [s.id, s.title])));
	return {
		customDir,
		overridesFolder: OVERRIDES,
		topicErrors,
		files: presentations.files.map((f) => ({
			...f,
			topicTitle: bundledTopics.find((t) => t.id === f.topicId)?.title ?? f.topicId,
			customizations: f.customizations.map((c) => ({ ...c, slideTitle: c.slideId && (slideTitles.get(c.slideId) ?? c.slideId) }))
		})),
		topics: presentations.topics.map((t) => ({
			id: t.id,
			title: t.title,
			version: t.version,
			series: SERIES[t.series],
			draft: t.review === 'draft',
			tracks: t.tracks.map((x) => TRACK_LABELS[x]),
			notes: t.presenterNotes.map((n) => n.text),
			takeaway: t.takeaway,
			slides: t.slides.map((s) => ({
				id: s.id,
				title: s.title,
				tracks: (s.tracks ?? t.tracks).map((x) => TRACK_LABELS[x]),
				questions: s.questions.map((q) => ({ id: q.id, text: q.text, tracks: (q.tracks ?? []).map((x) => TRACK_LABELS[x]) })),
				notes: (s.presenterNotes ?? []).map((n) => n.text),
				takeaway: s.takeaway ?? ''
			}))
		}))
	};
};

export const actions: Actions = {
	reload: () => {
		const { files } = reloadPresentations();
		const bad = files.filter((f) => f.problems.length).length;
		return { message: bad ? 'Reloaded. Some files have problems, listed below.' : 'Content reloaded.' };
	},

	keep: async ({ request, locals }) => {
		const data = await request.formData();
		const field = (key: string) => String(data.get(key) ?? '');
		const { db, presentations } = app();
		try {
			keepCustomization(db, presentations, field('file'), field('path'), field('currentHash'), locals.owner!, new Date());
		} catch (err) {
			if (err instanceof CustomContentError) return fail(400, { error: err.message });
			throw err;
		}
		reloadPresentations();
		return { message: 'Kept your version.' };
	},

	reset: async ({ request }) => {
		const data = await request.formData();
		const { bundledTopics, customDir } = app();
		try {
			useDefault(bundledTopics, customDir, String(data.get('file') ?? ''), String(data.get('path') ?? ''), new Date());
		} catch (err) {
			if (err instanceof CustomContentError) return fail(400, { error: err.message });
			throw err;
		}
		reloadPresentations();
		return { message: 'Back to the default. Your earlier file was copied to the previous folder.' };
	}
};

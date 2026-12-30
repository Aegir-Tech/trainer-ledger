import { error, fail, redirect } from '@sveltejs/kit';
import { app } from '#lib/server/context.ts';
import { DocumentError, listDocuments } from '#lib/server/documents/store.ts';
import { DOCUMENT_TYPES } from '#lib/server/documents/types.ts';
import { saveUploads } from '#lib/server/documents/upload.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import { PHASES } from '#lib/server/standards/training.ts';
import { logContext, packFor } from '#lib/server/training/context.ts';
import { KINDS, LOG_METHODS, LogError, PHASES_FOR, STATES, checkSigning, correctEntry, entryHistory, evidenceOf, getEntry, listEntries, removeEntry, verifyEntry } from '#lib/server/training/log.ts';
import { zoned } from '#lib/server/training/time.ts';
import { describeFacts, formChoices, historyView, readForm, toForm } from '#lib/server/training/view.ts';
import type { Actions, PageServerLoad } from './$types';

const load404 = (id: string) => getEntry(app().db, id) ?? error(404, 'Record not found');

export const load: PageServerLoad = ({ params, locals }) => {
	const { db } = app();
	const entry = load404(params.id);
	const { actor, now, timeZone } = logContext(locals.owner!);
	const paper = entry.kind === 'external_total' || entry.kind === 'credit';
	return {
		entry: {
			id: entry.entryId,
			revision: entry.revision,
			kind: entry.kind,
			kindLabel: KINDS[entry.kind],
			title: entry.title,
			state: entry.state,
			stateLabel: STATES[entry.state],
			courseId: entry.enrollmentId,
			name: entry.fullName,
			track: TRACK_LABELS[entry.track],
			timeZone: entry.startTime ? entry.timeZone : null
		},
		facts: describeFacts(entry),
		evidence: evidenceOf(db, entry.id),
		values: toForm(entry),
		choices: formChoices,
		phases: PHASES_FOR[entry.track].map((value) => ({ value, label: PHASES[value] })),
		paper,
		verifier: { name: actor.trainerName, member: actor.trainerMember },
		methods: Object.entries(LOG_METHODS)
			.filter(([value]) => !paper || value !== 'observed')
			.map(([value, label]) => ({ value, label })),
		documents: listDocuments(db, { personId: entry.personId }).map((d) => ({ id: d.id, name: d.originalName, type: DOCUMENT_TYPES[d.docType] })),
		group: listEntries(db)
			.filter((e) => e.groupId === entry.groupId && e.entryId !== entry.entryId && e.state !== 'void')
			.map((e) => ({ id: e.entryId, name: e.fullName, stateLabel: STATES[e.state] })),
		history: historyView(db, entryHistory(db, entry.entryId)),
		today: zoned(now.getTime(), timeZone).date
	};
};

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

export const actions: Actions = {
	verify: async ({ params, request, locals }) => {
		const { db, docsDir } = app();
		const entry = load404(params.id);
		const data = await request.formData();
		const context = logContext(locals.owner!);
		const input = { method: text(data, 'method'), verifiedOn: text(data, 'verifiedOn'), documentIds: data.getAll('documentIds').map(String) };
		const revision = Number(text(data, 'revision'));
		try {
			// Checked first, so a rejected verification does not leave its photos behind.
			checkSigning(db, params.id, revision, input, context);
			const meta = { docType: entry.kind === 'credit' ? 'prior_credit' : 'supplemental_record', note: `Evidence for ${entry.title}`, uploader: locals.owner!, personId: entry.personId };
			input.documentIds.push(...(await saveUploads(db, docsDir, data, 'files', meta, context.now)));
			verifyEntry(db, params.id, revision, input, context);
		} catch (err) {
			if (err instanceof LogError || err instanceof DocumentError) return fail(400, { verifyError: err.message, verify: input });
			throw err;
		}
		// On to the next record waiting for this person, if there is one.
		redirect(303, `/training?done=verified&state=pending&course=${entry.enrollmentId}`);
	},

	correct: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		const values = readForm(data);
		const reason = text(data, 'reason');
		try {
			correctEntry(app().db, params.id, Number(text(data, 'revision')), values, reason, packFor, logContext(locals.owner!));
		} catch (err) {
			if (err instanceof LogError) return fail(400, { correctError: err.message, values, reason });
			throw err;
		}
		return { message: 'Correction saved. Verify the record again for it to count.' };
	},

	remove: async ({ params, request, locals }) => {
		load404(params.id);
		const data = await request.formData();
		try {
			removeEntry(app().db, params.id, Number(text(data, 'revision')), text(data, 'reason'), logContext(locals.owner!));
		} catch (err) {
			if (err instanceof LogError) return fail(400, { removeError: err.message });
			throw err;
		}
		return { message: 'Removed. It no longer counts and stays in the history.' };
	}
};

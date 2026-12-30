import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { saveDocument } from '../documents/store.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { enroll, logInput, world } from '../testing/world.ts';
import { addEntries } from '../training/log.ts';
import { IecError, addSubmission, closure, iecStatus, listSubmissions, loadSubmissionForms, markProcessed, recordIecState } from './iec.ts';
import type { RequirementStatus } from '../standards/evaluate.ts';
import { summarize } from './summary.ts';
import { latestVerifications, recordVerification, type VerificationInput } from './verifications.ts';

const now = new Date('2026-12-29T15:00:00Z');
const today = '2026-12-29';
const actor = { user: 'trainer', trainerName: 'Pat Trainer', trainerMember: 'SDI 12345' };

function setup(track = 'iec') {
	const w = world();
	const t = tempDir();
	const c = enroll(w.db, w.pack, track, 'Sam Instructor');
	const upload = (docType = 'other', name = 'p.jpg', at = now) =>
		saveDocument(w.db, t.dir, { bytes: SAMPLE.jpeg, originalName: name, docType, note: '', uploader: 'trainer', personId: c.personId }, at);
	return { ...w, c, upload, cleanup: t.cleanup };
}

describe('IEC lifecycle', () => {
	it('records scheduled, in progress and completed with the instructor as evaluator', () => {
		const { db, c, cleanup } = setup();
		try {
			recordIecState(db, c.id, { state: 'scheduled', onDate: '2027-01-10', notes: '' }, actor, now, today);
			expect(() => recordIecState(db, c.id, { state: 'completed', onDate: today, notes: '' }, actor, now, today)).toThrow(/in progress/);
			recordIecState(db, c.id, { state: 'in_progress', onDate: '2026-12-20', notes: '' }, actor, new Date('2026-12-29T16:00:00Z'), today);
			recordIecState(db, c.id, { state: 'completed', onDate: today, notes: 'Passed all evaluations' }, actor, new Date('2026-12-29T17:00:00Z'), today);
			const s = iecStatus(db, c.id);
			expect(s.current).toMatchObject({ state: 'completed', onDate: today, evaluator: 'Pat Trainer', evaluatorMember: 'SDI 12345' });
			expect(s.startedOn).toBe('2026-12-20');
			expect(s.history.map((h) => h.state)).toEqual(['completed', 'in_progress', 'scheduled']);
		} finally {
			cleanup();
		}
	});

	it('validates the state, date, track and instructor identity', () => {
		const { db, pack, c, cleanup } = setup();
		try {
			const dmc = enroll(db, pack, 'dmc', 'D');
			expect(() => recordIecState(db, dmc.id, { state: 'scheduled', onDate: today, notes: '' }, actor, now, today)).toThrow(/incoming IEC/);
			expect(() => recordIecState(db, c.id, { state: 'graduated' as never, onDate: today, notes: '' }, actor, now, today)).toThrow(/state/);
			expect(() => recordIecState(db, c.id, { state: 'scheduled', onDate: 'soon', notes: '' }, actor, now, today)).toThrow(/date/);
			expect(() => recordIecState(db, c.id, { state: 'in_progress', onDate: '2027-02-01', notes: '' }, actor, now, today)).toThrow(/future/);
			expect(() => recordIecState(db, c.id, { state: 'scheduled', onDate: today, notes: '' }, { ...actor, trainerName: '' }, now, today)).toThrow(/Settings/);
			expect(() => recordIecState(db, 'missing', { state: 'scheduled', onDate: today, notes: '' }, actor, now, today)).toThrow(IecError);
		} finally {
			cleanup();
		}
	});

	it('starts with no IEC record', () => {
		const { db, c, cleanup } = setup();
		try {
			expect(iecStatus(db, c.id)).toEqual({ current: null, startedOn: null, history: [] });
		} finally {
			cleanup();
		}
	});
});

describe('submissions', () => {
	it('captures each submitted form with its photos, then agency processing separately', () => {
		const { db, c, upload, cleanup } = setup();
		try {
			const photo = upload('submitted_form', 'dla.jpg');
			expect(() => addSubmission(db, c.id, { formName: 'Dive Leader Application', submittedOn: today, notes: '', documentIds: [] }, actor, now, today)).toThrow(/photo/);
			const id = addSubmission(db, c.id, { formName: 'Dive Leader Application', submittedOn: today, notes: '', documentIds: [photo.id] }, actor, now, today);
			expect(listSubmissions(db, c.id)).toEqual([
				expect.objectContaining({ id, formName: 'Dive Leader Application', submittedOn: today, submittedBy: 'Pat Trainer', processedOn: null, documents: [{ id: photo.id, originalName: 'dla.jpg' }] })
			]);
			markProcessed(db, c.id, id, { processedOn: today, reference: 'SDI #4455' }, actor, now, today);
			expect(listSubmissions(db, c.id)[0]).toMatchObject({ processedOn: today, processedReference: 'SDI #4455', processedBy: 'trainer' });
			expect(() => markProcessed(db, c.id, id, { processedOn: today, reference: '' }, actor, now, today)).toThrow(/already/);
		} finally {
			cleanup();
		}
	});

	it('validates the form, dates and evidence', () => {
		const { db, pack, c, upload, cleanup } = setup();
		try {
			const other = enroll(db, pack, 'iec', 'O');
			const photo = upload();
			const add = (over: object) => () =>
				addSubmission(db, c.id, { formName: 'X', submittedOn: today, notes: '', documentIds: [photo.id], ...over }, actor, now, today);
			expect(add({ formName: ' ' })).toThrow(/form/);
			expect(add({ submittedOn: '2027-01-05' })).toThrow(/future/);
			expect(() => addSubmission(db, other.id, { formName: 'X', submittedOn: today, notes: '', documentIds: [photo.id] }, actor, now, today)).toThrow(/document/);
			const id = add({})();
			expect(() => markProcessed(db, c.id, id, { processedOn: 'x', reference: '' }, actor, now, today)).toThrow(/date/);
			expect(() => markProcessed(db, other.id, id, { processedOn: today, reference: '' }, actor, now, today)).toThrow(/not found/);
		} finally {
			cleanup();
		}
	});
});

describe('closure', () => {
	const verify = (over: Partial<VerificationInput>): VerificationInput => ({
		requirementId: '',
		state: 'verified',
		method: 'reviewed_original',
		conductedBy: '',
		conductedByMember: '',
		verifiedOn: today,
		valueNumber: null,
		valueDate: null,
		expiresOn: null,
		notes: '',
		reason: '',
		documentIds: [],
		...over
	});

	it('is complete only when IDC proof, IEC result, folder, paperwork and submissions are all in', () => {
		const { db, pack, c, upload, cleanup } = setup();
		try {
			const state = () => {
				const iec = iecStatus(db, c.id);
				const summary = summarize(pack, 'iec', latestVerifications(db, c.id), today, 30, { iecStartedOn: iec.startedOn ?? undefined });
				return closure(db, c.id, summary, iec);
			};
			expect(state().complete).toBe(false);
			expect(state().items.map((i) => i.done)).toEqual([false, false, false, false, false, false, false]);

			const sheet = upload('tracking_sheet', 'sheet.jpg');
			recordVerification(
				db,
				pack,
				c.id,
				verify({ requirementId: 'iec.idc_completion', method: 'external_record', conductedBy: 'Jordan', conductedByMember: 'SDI 777', valueDate: '2026-10-01', documentIds: [sheet.id] }),
				actor,
				now,
				today
			);
			recordIecState(db, c.id, { state: 'in_progress', onDate: '2026-12-20', notes: '' }, actor, now, today);
			recordIecState(db, c.id, { state: 'completed', onDate: today, notes: '' }, actor, new Date('2026-12-29T16:00:00Z'), today);
			expect(state().items.slice(0, 2).map((i) => i.done)).toEqual([true, true]);

			upload('record_folder', 'folder-before.jpg', new Date('2026-12-29T15:30:00Z'));
			expect(state().items[2].done).toBe(false);
			upload('record_folder', 'folder.jpg', new Date('2026-12-29T17:00:00Z'));
			expect(state().items[2].done).toBe(true);

			const photo = upload('submitted_form');
			const id = addSubmission(db, c.id, { formName: 'Dive Leader Application', submittedOn: today, notes: '', documentIds: [photo.id] }, actor, now, today);
			expect(state().items[4].done).toBe(true);
			expect(state().agency).toBe('Submitted, awaiting agency processing');
			markProcessed(db, c.id, id, { processedOn: today, reference: '' }, actor, now, today);
			expect(state().agency).toBe('Processed by the agency');

			expect(state().items[3].done).toBe(false);
			expect(state().complete).toBe(false);
		} finally {
			cleanup();
		}
	});

	it('stays open when the IDC trainer also evaluated the IEC, whichever was recorded first', () => {
		const { db, pack, c, upload, cleanup } = setup();
		try {
			const item = () => closure(db, c.id, summarize(pack, 'iec', new Map(), today, 30, {}), iecStatus(db, c.id)).items.at(-1)!;
			const conducted = (conductedBy: string, conductedByMember: string) =>
				recordVerification(
					db,
					pack,
					c.id,
					verify({ requirementId: 'iec.idc_completion', method: 'external_record', conductedBy, conductedByMember, valueDate: '2026-10-01', documentIds: [upload().id], reason: 'x' }),
					actor,
					now,
					today
				);
			const evaluation = logInput({ kind: 'evaluation', phase: 'iec', lesson: 'open', title: 'Mask', result: 'passed', professional: 'Lee', professionalMember: 'SDI 555', professionalRole: 'instructor_trainer' });
			addEntries(db, [c.id], [evaluation], () => pack, { actor, now, timeZone: 'UTC' });
			expect(item()).toMatchObject({ done: false, detail: 'After both are recorded' });
			conducted('Lee', '555');
			expect(item()).toMatchObject({ done: false, detail: expect.stringContaining('Lee is recorded for both') });
			conducted('Jordan', 'SDI 777');
			expect(item()).toMatchObject({ done: true, detail: 'IDC by Jordan' });
			recordIecState(db, c.id, { state: 'in_progress', onDate: today, notes: '' }, actor, now, today);
			expect(item().done).toBe(true);
			conducted('Pat Trainer', 'SDI 12345');
			expect(item()).toMatchObject({ done: false, detail: expect.stringContaining('Pat Trainer') });
			recordIecState(db, c.id, { state: 'in_progress', onDate: today, notes: '' }, { ...actor, trainerMember: '' }, new Date('2026-12-29T16:00:00Z'), today);
			expect(item().done).toBe(false);
		} finally {
			cleanup();
		}
	});

	it('stays open until the training log meets every hour and evaluation minimum', () => {
		const { db, pack, c, cleanup } = setup();
		try {
			const iec = iecStatus(db, c.id);
			const at = (training: RequirementStatus[], outstanding: number) =>
				closure(db, c.id, { ...summarize(pack, 'iec', new Map(), today, 30, {}), training, trainingOutstanding: outstanding }, iec).items.at(-2)!;
			const done = { id: 'x', label: 'x', state: 'met', detail: '' } as const;
			expect(closure(db, c.id, summarize(pack, 'iec', new Map(), today, 30, {}), iec).items.at(-2)).toEqual({
				label: 'Training hours and evaluations',
				done: false,
				detail: '9 outstanding'
			});
			expect(at([done], 0).done).toBe(true);
			expect(at([done], 1).done).toBe(false);
			// A standards pack without training requirements cannot show that they are met.
			expect(at([], 0)).toMatchObject({ done: false, detail: expect.stringContaining('no training requirements') });
		} finally {
			cleanup();
		}
	});
});

describe('loadSubmissionForms', () => {
	it('loads the bundled list of agency forms', () => {
		const forms = loadSubmissionForms(path.join(process.cwd(), 'content', 'defaults', 'submission-forms.json'));
		expect(forms).toContain('IDC/IEC Tracking Sheet');
		expect(forms).toContain('Dive Leader Record Folder');
	});

	it('rejects a malformed list', () => {
		const t = tempDir();
		try {
			const file = path.join(t.dir, 'forms.json');
			writeFileSync(file, JSON.stringify({ format: 1, forms: ['ok', 3] }));
			expect(() => loadSubmissionForms(file)).toThrow(/submission forms/);
		} finally {
			t.cleanup();
		}
	});
});

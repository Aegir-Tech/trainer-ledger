import { mkdirSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DocumentError, getDocument, listDocuments, saveDocument } from '../documents/store.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { enroll, logInput, world } from '../testing/world.ts';
import { addEntries, correctEntry, getEntry, removeEntry, verifyEntry } from '../training/log.ts';
import { createEnrollment, type Enrollment } from './enrollments.ts';
import { addSubmission, closure, iecStatus, recordIecState } from './iec.ts';
import { personDocuments, proofFor } from './proof.ts';
import { VerificationError, evidenceFor, history, latestVerifications, recordVerification, recordWithUploads, startingState, type VerificationInput } from './verifications.ts';
import { enrollmentView } from './view.ts';

const now = new Date('2026-12-29T15:00:00Z');
const later = (hours: number) => new Date(now.getTime() + hours * 3_600_000);
const today = '2026-12-29';
const actor = { user: 'trainer', trainerName: 'Pat Trainer', trainerMember: 'SDI 12345' };
const input = (over: Partial<VerificationInput> = {}): VerificationInput => ({
	requirementId: 'dmc.age',
	state: 'verified',
	method: '',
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

let w: ReturnType<typeof world>;
let alex: Enrollment;
let dir: string;
let cleanup: () => void;
beforeEach(() => {
	w = world();
	alex = enroll(w.db, w.pack, 'dmc', 'Alex Diver');
	({ dir, cleanup } = tempDir());
	mkdirSync(dir, { recursive: true });
});
afterEach(() => cleanup());

const upload = (who = alex, over: { docType?: string; at?: Date; replacesId?: string } = {}) =>
	saveDocument(
		w.db,
		dir,
		{ bytes: SAMPLE.png, originalName: 'card.png', docType: over.docType ?? 'credential', note: '', uploader: 't', personId: who.personId, replacesId: over.replacesId },
		over.at ?? now
	).id;
const record = (over: Partial<VerificationInput>, who = alex, at = now) => recordVerification(w.db, w.pack, who.id, input(over), actor, at, today);
const proof = (id: string, findPack: Parameters<typeof proofFor>[2] = () => w.pack) => proofFor(w.db, [getDocument(w.db, id)!], findPack).get(id)!;
const unused = { label: 'Not used as proof yet', uses: [] };

describe('proof uploaded with a requirement', () => {
	const files = (...all: Buffer[]) => {
		const form = new FormData();
		all.forEach((bytes, i) => form.append('files', new File([new Uint8Array(bytes)], `page-${i + 1}.png`)));
		return form;
	};
	const send = (over: Partial<VerificationInput>, form = files(SAMPLE.png), who = alex) =>
		recordWithUploads(w.db, dir, w.pack, who.id, input(over), form, { docType: 'credential', note: '', personId: who.personId }, actor, now, today);
	const stored = () => [listDocuments(w.db).length, readdirSync(dir).filter((f) => f !== '.tmp').length];

	it('verifies it as a reviewed document when no method is chosen', async () => {
		const id = await send({}, files(SAMPLE.png, SAMPLE.jpeg));
		expect(latestVerifications(w.db, alex.id).get('dmc.age')).toMatchObject({ id, state: 'verified', method: 'reviewed_original', verifier: 'Pat Trainer' });
		expect(evidenceFor(w.db, id)).toHaveLength(2);
		expect(stored()).toEqual([2, 2]);
	});

	it('does the same for a file already stored, and keeps a method that was chosen', () => {
		record({ documentIds: [upload()] });
		record({ requirementId: 'dmc.rescue', method: 'paper_signoff', documentIds: [upload()] });
		const latest = latestVerifications(w.db, alex.id);
		expect(latest.get('dmc.age')?.method).toBe('reviewed_original');
		expect(latest.get('dmc.rescue')?.method).toBe('paper_signoff');
	});

	it('still asks how it was verified when there is no proof', async () => {
		await expect(send({}, new FormData())).rejects.toMatchObject({ field: 'method', message: 'Choose how it was verified.' });
	});

	it('takes it as another trainer’s record when one is named, unless a method was chosen', async () => {
		await expect(send({ conductedBy: 'Jordan Smith' })).rejects.toMatchObject({ field: 'conductedByMember' });
		await send({ conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777' });
		await send({ requirementId: 'dmc.rescue', method: 'paper_signoff', conductedBy: 'Jordan Smith' });
		const latest = latestVerifications(w.db, alex.id);
		expect(latest.get('dmc.age')).toMatchObject({ method: 'external_record', conductedBy: 'Jordan Smith' });
		expect(latest.get('dmc.rescue')).toMatchObject({ method: 'paper_signoff', conductedBy: '' });
	});

	it('starts at verified whatever came before, except not applicable', () => {
		expect(startingState()).toBe('verified');
		for (const state of ['pending', 'received', 'requires_correction', 'verified'] as const) expect(startingState({ state })).toBe('verified');
		expect(startingState({ state: 'not_applicable' })).toBe('not_applicable');
	});

	it('respects another state', async () => {
		await send({ state: 'requires_correction' });
		expect(latestVerifications(w.db, alex.id).get('dmc.age')).toMatchObject({ state: 'requires_correction', method: '', verifier: '' });
	});

	it('takes work by another trainer as their record, and still needs their name and number', async () => {
		const sam = enroll(w.db, w.pack, 'iec', 'Sam Incoming');
		const idc = { requirementId: 'iec.idc_completion', valueDate: '2026-11-01' };
		await expect(send(idc, undefined, sam)).rejects.toMatchObject({ field: 'conductedBy' });
		await expect(send({ ...idc, conductedBy: 'Jordan Smith' }, undefined, sam)).rejects.toMatchObject({ field: 'conductedByMember' });
		expect(stored()).toEqual([0, 0]);
		await send({ ...idc, conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777' }, undefined, sam);
		expect(latestVerifications(w.db, sam.id).get('iec.idc_completion')).toMatchObject({ method: 'external_record', conductedBy: 'Jordan Smith' });
	});

	it.each([
		['a missing number', { requirementId: 'dmc.dives' }, 'valueNumber'],
		['a missing date', { requirementId: 'paper.medical' }, 'valueDate'],
		['a missing expiry', { requirementId: 'dmc.first_aid' }, 'expiresOn'],
		['a missing verification date', { verifiedOn: null }, 'verifiedOn'],
		['someone else’s document', { documentIds: ['nope'] }, undefined]
	])('names the field and stores nothing for %s', async (_, over, field) => {
		const err = await send(over).catch((e: unknown) => e);
		expect(err).toBeInstanceOf(VerificationError);
		expect((err as { field?: string }).field).toBe(field);
		expect(stored()).toEqual([0, 0]);
		expect(history(w.db, alex.id, ['requirementId' in over ? over.requirementId : 'dmc.age'])).toEqual([]);
	});

	it('stores nothing when one of several files is not accepted', async () => {
		await expect(send({}, files(SAMPLE.png, SAMPLE.svg))).rejects.toThrow(DocumentError);
		expect(stored()).toEqual([0, 0]);
	});

	it('needs a reason to change a verified record, also when the same form arrives twice at once', async () => {
		const results = await Promise.allSettled([send({}), send({})]);
		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { field: 'reason' } });
		expect(stored()).toEqual([1, 1]);
		await send({ reason: 'Clearer photo' });
		expect(history(w.db, alex.id, ['dmc.age']).map((h) => h.reason)).toEqual(['Clearer photo', '']);
	});

	it('does not count a value below the rule as met, and never verifies what the log measures', async () => {
		await send({ requirementId: 'dmc.dives', valueNumber: 39 });
		const view = enrollmentView(w.db, alex, () => w.pack, now);
		expect('summary' in view && view.summary.prerequisites.find((r) => r.id === 'dmc.dives')?.state).toBe('not_met');
		await expect(send({ requirementId: 'dmc.hours.total' })).rejects.toThrow(/training log/);
		expect(stored()).toEqual([1, 1]);
	});
});

describe('the status of a file', () => {
	it('is not used until a record cites it, whatever its type or stored status', () => {
		const id = upload(alex, { docType: 'medical_clearance' });
		expect(proof(id)).toMatchObject(unused);
		expect(proofFor(w.db, [], () => w.pack).size).toBe(0);
	});

	it('is verified, naming and linking every record it proves', () => {
		const id = upload();
		record({ documentIds: [id] });
		record({ requirementId: 'dmc.specialties.deep', documentIds: [id] });
		const idc = createEnrollment(w.db, w.pack, alex.personId, 'idc', 'trainer', now);
		record({ requirementId: 'idc.age', documentIds: [id], state: 'requires_correction' }, idc);
		const p = proof(id);
		expect(p).toMatchObject({ label: 'Verified', relation: 'Proof of' });
		expect(p.uses.map((u) => [u.what, u.course, u.state, u.href])).toEqual([
			['Age 18 or older', 'Divemaster (DMC)', 'Verified', `/courses/${alex.id}/verify/dmc.age`],
			['Specialty certifications or equivalent: Deep', 'Divemaster (DMC)', 'Verified', `/courses/${alex.id}/verify/dmc.specialties.deep`],
			['Age 18 or older', 'Instructor (IDC)', 'Needs correction', `/courses/${idc.id}/verify/idc.age`]
		]);
	});

	it.each([
		['requires_correction', 'Needs correction'],
		['received', 'Received'],
		['pending', 'Not received']
	] as const)('shows the state of a record that is %s', (state, label) => {
		const id = upload();
		record({ state, documentIds: [id] });
		expect(proof(id)).toMatchObject({ label, relation: 'Attached to' });
	});

	it('follows the newest record of the requirement', () => {
		const [old, fresh] = [upload(), upload()];
		record({ documentIds: [old] });
		record({ documentIds: [fresh], reason: 'Renewed' }, alex, later(1));
		expect(proof(old)).toMatchObject({ label: 'Only in an earlier record', uses: [{ what: 'Age 18 or older' }] });
		expect(proof(fresh).label).toBe('Verified');
		// Used elsewhere, only the current use is named.
		record({ requirementId: 'dmc.rescue', documentIds: [old] });
		expect(proof(old)).toMatchObject({ label: 'Verified', uses: [{ state: 'Verified' }] });
		expect(proof(old).uses).toHaveLength(1);
		// Two records in the same moment: the last one written decides, as on the course.
		record({ state: 'requires_correction', documentIds: [fresh], reason: 'Blurred' }, alex, later(1));
		expect(proof(fresh)).toMatchObject({ label: 'Needs correction' });
		expect(proof(fresh).uses).toHaveLength(1);
	});

	it('follows a training record through verification, correction and removal', () => {
		const context = { actor, now, timeZone: 'America/New_York' };
		const facts = logInput({ phase: 'dmc', category: 'open', title: 'Navigation', startTime: '09:00', endTime: '11:00' });
		const [entry] = addEntries(w.db, [alex.id], [facts], () => w.pack, context);
		const [first, second] = [upload(), upload()];
		const verify = (id: string) => verifyEntry(w.db, entry, getEntry(w.db, entry)!.revision, { method: 'observed', verifiedOn: today, documentIds: [id] }, context);
		verify(first);
		expect(proof(first)).toMatchObject({ label: 'Verified', uses: [{ what: 'Training log: Navigation, 2026-12-01', href: `/training/${entry}` }] });
		correctEntry(w.db, entry, 2, { ...facts, endTime: '10:30' }, 'Shorter', () => w.pack, context);
		expect(proof(first).label).toBe('Waiting to be verified');
		verify(second);
		expect(proof(first).label).toBe('Only in an earlier record');
		expect(proof(second).label).toBe('Verified');
		removeEntry(w.db, entry, 4, 'Entered twice', context);
		expect(proof(first).label).toBe('Only in a removed record');
		expect(proof(second)).toMatchObject({ label: 'Only in a removed record', relation: 'Attached to' });
	});

	it('counts what was sent to the agency, and the record folder exactly when the course does', () => {
		const sam = enroll(w.db, w.pack, 'iec', 'Sam Incoming');
		const form = upload(sam, { docType: 'submitted_form' });
		addSubmission(w.db, sam.id, { formName: 'Dive Leader Application', submittedOn: today, notes: '', documentIds: [form] }, actor, now, today);
		expect(proof(form)).toMatchObject({ label: 'Verified', uses: [{ what: 'Form sent to the agency: Dive Leader Application', href: `/courses/${sam.id}#iec` }] });

		const early = upload(sam, { docType: 'record_folder' });
		const captured = () => {
			const view = enrollmentView(w.db, sam, () => w.pack, now);
			if (!('summary' in view)) throw new Error('no pack');
			return closure(w.db, sam.id, view.summary, iecStatus(w.db, sam.id)).items.find((i) => i.label === 'Completed record folder captured')!.done;
		};
		recordIecState(w.db, sam.id, { state: 'in_progress', onDate: today, notes: '' }, actor, later(1), today);
		recordIecState(w.db, sam.id, { state: 'completed', onDate: today, notes: '' }, actor, later(2), today);
		expect([proof(early).label, captured()]).toEqual(['Not used as proof yet', false]);
		const folder = upload(sam, { docType: 'record_folder', at: later(3) });
		expect(captured()).toBe(true);
		expect(proof(folder)).toMatchObject({ label: 'Verified', uses: [{ what: 'Completed record folder' }] });
		recordIecState(w.db, sam.id, { state: 'additional_development', onDate: today, notes: '' }, actor, later(4), today);
		expect([proof(folder).label, captured()]).toEqual(['Not used as proof yet', false]);
	});

	it('is replaced once a new version exists, which proves nothing until it is cited', () => {
		const old = upload();
		record({ documentIds: [old] });
		const fresh = upload(alex, { replacesId: old });
		expect(proof(old)).toMatchObject({ label: 'Replaced', relation: 'Proof of', uses: [{ what: 'Age 18 or older' }] });
		expect(proof(fresh)).toMatchObject(unused);
	});

	it('falls back to the requirement id and the course when the standards pack is missing', () => {
		const id = upload();
		record({ documentIds: [id] });
		expect(proof(id, () => undefined).uses).toMatchObject([{ what: 'dmc.age', href: `/courses/${alex.id}` }]);
	});

	it('is listed with each of a person’s documents, in the same number of queries however many there are', () => {
		const used = upload();
		record({ documentIds: [used] });
		const other = upload();
		upload(enroll(w.db, w.pack, 'dmc', 'Bo'));
		const list = personDocuments(w.db, alex.personId, () => w.pack);
		expect(new Map(list.map((d) => [d.id, d.proof.label]))).toEqual(new Map([[other, 'Not used as proof yet'], [used, 'Verified']]));

		const prepare = w.db.prepare.bind(w.db);
		let queries = 0;
		w.db.prepare = (sql: string) => (queries++, prepare(sql));
		proofFor(w.db, listDocuments(w.db), () => w.pack);
		expect(queries).toBe(5);
	});

	it('describes the documents to choose from: only that person\'s own, and none that were replaced', () => {
		const old = upload();
		const kept = saveDocument(
			w.db,
			dir,
			{ bytes: SAMPLE.pdf, originalName: 'card.pdf', name: 'Rescue card', docType: 'credential', note: 'Both sides', uploader: 't', personId: alex.personId, replacesId: old },
			later(1)
		).id;
		upload(enroll(w.db, w.pack, 'dmc', 'Bo Buddy'));
		record({ documentIds: [kept] });
		const list = personDocuments(w.db, alex.personId, () => w.pack);
		expect(list).toEqual([
			{
				id: kept,
				name: 'Rescue card',
				type: 'Certification or credential',
				mediaType: 'application/pdf',
				note: 'Both sides',
				uploadedAt: later(1).toISOString(),
				proof: expect.objectContaining({ label: 'Verified', relation: 'Proof of', uses: [expect.objectContaining({ what: 'Age 18 or older' })] })
			}
		]);
	});
});

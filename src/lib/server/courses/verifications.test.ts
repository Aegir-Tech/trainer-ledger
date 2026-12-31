import { describe, expect, it } from 'vitest';
import { saveDocument } from '../documents/store.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { enroll, world } from '../testing/world.ts';
import { createEnrollment, setEnrollmentStatus } from './enrollments.ts';
import { findRequirement } from '../standards/pack.ts';
import { VerificationError, checkedTooEarly, describeRecord, evidenceFor, history, latestVerifications, recordVerification, startingValues, type Actor, type VerificationInput } from './verifications.ts';

const now = new Date('2026-12-29T15:00:00Z');
const today = '2026-12-29';
const actor: Actor = { user: 'trainer', trainerName: 'Pat Trainer', trainerMember: 'SDI 12345' };
const setup = (track = 'dmc') => {
	const w = world();
	const c = enroll(w.db, w.pack, track, 'A');
	return { ...w, c };
};
const v = (over: Partial<VerificationInput> = {}): VerificationInput => ({
	requirementId: 'dmc.age',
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
const doc = (db: ReturnType<typeof world>['db'], dir: string, personId: string, name = 'a.png') =>
	saveDocument(db, dir, { bytes: SAMPLE.png, originalName: name, docType: 'credential', note: '', uploader: 't', personId }, now);

describe('recordVerification', () => {
	it('records the instructor from settings as the verifier', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v(), actor, now, today);
		expect(latestVerifications(db, c.id).get('dmc.age')).toMatchObject({ state: 'verified', verifier: 'Pat Trainer', verifierMember: 'SDI 12345', verifiedOn: today });
	});

	it('needs the instructor name in settings before verifying, but not for receiving', () => {
		const { db, pack, c } = setup();
		const nameless = { ...actor, trainerName: '' };
		expect(() => recordVerification(db, pack, c.id, v(), nameless, now, today)).toThrow(/Settings/);
		recordVerification(db, pack, c.id, v({ state: 'received', method: '', verifiedOn: null }), nameless, now, today);
		expect(latestVerifications(db, c.id).get('dmc.age')?.verifier).toBe('');
	});

	it('keeps received and verified as separate states in history', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v({ state: 'received', method: '', verifiedOn: null }), actor, now, today);
		recordVerification(db, pack, c.id, v(), actor, new Date('2026-12-29T16:00:00Z'), today);
		expect(history(db, c.id, ['dmc.age']).map((h) => h.state)).toEqual(['verified', 'received']);
	});

	it('requires a reason to change a verified record, and keeps the prior record', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v({ requirementId: 'dmc.dives', valueNumber: 45 }), actor, now, today);
		const change = v({ requirementId: 'dmc.dives', valueNumber: 38 });
		expect(() => recordVerification(db, pack, c.id, change, actor, now, today)).toThrow(/reason/);
		recordVerification(db, pack, c.id, { ...change, reason: 'Recounted logbook' }, actor, new Date('2026-12-29T17:00:00Z'), today);
		const h = history(db, c.id, ['dmc.dives']);
		expect(h.map((x) => [x.valueNumber, x.reason])).toEqual([
			[38, 'Recounted logbook'],
			[45, '']
		]);
		expect(h[0].supersedesId).toBe(h[1].id);
	});

	it('names who conducted it when the record comes from another trainer', () => {
		const { db, pack, c } = setup();
		const ext = v({ method: 'external_record' });
		expect(() => recordVerification(db, pack, c.id, ext, actor, now, today)).toThrow(/conducted/i);
		expect(() => recordVerification(db, pack, c.id, { ...ext, conductedBy: 'Jordan Smith' }, actor, now, today)).toThrow(/member number/);
		recordVerification(db, pack, c.id, { ...ext, conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777' }, actor, now, today);
		expect(latestVerifications(db, c.id).get('dmc.age')).toMatchObject({ conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777', verifier: 'Pat Trainer' });
	});

	it('drops conducted-by details unless the record came from another trainer', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v({ conductedBy: 'Stray', conductedByMember: 'X' }), actor, now, today);
		expect(latestVerifications(db, c.id).get('dmc.age')).toMatchObject({ conductedBy: '', conductedByMember: '' });
	});

	it('an incoming IEC candidate needs the IDC trainer and the signed sheet as evidence', () => {
		const { db, pack, c } = setup('iec');
		const t = tempDir();
		try {
			const sheet = doc(db, t.dir, c.personId, 'sheet.jpg');
			const base = v({ requirementId: 'iec.idc_completion', valueDate: '2026-11-01' });
			expect(() => recordVerification(db, pack, c.id, base, actor, now, today)).toThrow(/another trainer/);
			const ext = { ...base, method: 'external_record' as const, conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777' };
			expect(() => recordVerification(db, pack, c.id, ext, actor, now, today)).toThrow(/Attach/);
			recordVerification(db, pack, c.id, { ...ext, documentIds: [sheet.id] }, actor, now, today);
			expect(latestVerifications(db, c.id).get('iec.idc_completion')?.valueDate).toBe('2026-11-01');
		} finally {
			t.cleanup();
		}
	});

	it('validates the fields each rule needs', () => {
		const { db, pack, c } = setup();
		const bad = (over: Partial<VerificationInput>) => () => recordVerification(db, pack, c.id, v(over), actor, now, today);
		expect(bad({ requirementId: 'idc.dives' })).toThrow(/does not apply/);
		expect(bad({ requirementId: 'nope' })).toThrow(/does not apply/);
		expect(bad({ verifiedOn: '2027-01-01' })).toThrow(/future/);
		expect(bad({ verifiedOn: null })).toThrow(/date/);
		expect(bad({ method: '' })).toThrow(/how/i);
		expect(bad({ requirementId: 'dmc.dives' })).toThrow(/number/);
		expect(bad({ requirementId: 'dmc.dives', valueNumber: -1 })).toThrow(/number/);
		expect(bad({ requirementId: 'dmc.first_aid' })).toThrow(/expiration/);
		expect(bad({ requirementId: 'paper.medical' })).toThrow(/approval date/);
		expect(bad({ requirementId: 'paper.medical', valueDate: '2027-02-01' })).toThrow(/future/);
		expect(bad({ requirementId: 'paper.medical', valueDate: '2026-12-01', expiresOn: 'soon' })).toThrow(/form expiry/);
		expect(bad({ requirementId: 'dmc.specialties' })).toThrow(/each item/);
		expect(bad({ state: 'not_applicable' })).toThrow(/not applicable/);
		expect(bad({ requirementId: 'paper.member_agreement', state: 'not_applicable' })).toThrow(/notes/i);
		expect(bad({ state: 'bogus' as never })).toThrow(/state/);
		expect(bad({ notes: 'x'.repeat(1001) })).toThrow(/too long/);
	});

	it('accepts item ids and not-applicable where allowed', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v({ requirementId: 'dmc.specialties.deep' }), actor, now, today);
		recordVerification(db, pack, c.id, v({ requirementId: 'paper.member_agreement', state: 'not_applicable', notes: 'Not an SDI member program' }), actor, now, today);
		const latest = latestVerifications(db, c.id);
		expect(latest.get('dmc.specialties.deep')?.state).toBe('verified');
		expect(latest.get('paper.member_agreement')?.state).toBe('not_applicable');
	});

	it('links evidence documents that belong to the person only', () => {
		const { db, pack, c } = setup();
		const other = enroll(db, pack, 'dmc', 'B');
		const t = tempDir();
		try {
			const mine = doc(db, t.dir, c.personId);
			const theirs = doc(db, t.dir, other.personId, 'b.png');
			expect(() => recordVerification(db, pack, c.id, v({ documentIds: [theirs.id] }), actor, now, today)).toThrow(/document/);
			const id = recordVerification(db, pack, c.id, v({ documentIds: [mine.id] }), actor, now, today);
			expect(evidenceFor(db, id).map((d) => d.id)).toEqual([mine.id]);
		} finally {
			t.cleanup();
		}
	});

	it('a document uploaded during one course can be cited in the same person\'s next course; each course verifies on its own', () => {
		const { db, pack, c } = setup();
		const t = tempDir();
		try {
			const card = doc(db, t.dir, c.personId, 'first-aid.png');
			recordVerification(db, pack, c.id, v({ documentIds: [card.id] }), actor, now, today);
			setEnrollmentStatus(db, c.id, 'completed', now);
			const idc = createEnrollment(db, pack, c.personId, 'idc', 'trainer', now);
			expect(latestVerifications(db, idc.id).size).toBe(0);
			const id = recordVerification(db, pack, idc.id, v({ requirementId: 'idc.age', documentIds: [card.id] }), actor, now, today);
			expect(evidenceFor(db, id).map((d) => d.id)).toEqual([card.id]);
		} finally {
			t.cleanup();
		}
	});

	it('refuses an unknown course', () => {
		const { db, pack } = setup();
		expect(() => recordVerification(db, pack, 'missing', v(), actor, now, today)).toThrow(VerificationError);
	});
});

describe('changing a record', () => {
	const checked = '2026-12-20';
	/** Records it, then gives what the form starts with and what the page says was saved. */
	const reopen = (track: string, over: Partial<VerificationInput>, documents = false) => {
		const { db, pack, c } = setup(track);
		const t = tempDir();
		try {
			const documentIds = documents ? [doc(db, t.dir, c.personId).id] : [];
			recordVerification(db, pack, c.id, v({ verifiedOn: checked, documentIds, ...over }), actor, now, today);
			const { requirement, item } = findRequirement(pack, over.requirementId!)!;
			const record = latestVerifications(db, c.id).get(over.requirementId!)!;
			return { form: startingValues(record, requirement, item, today), said: describeRecord(item ? { kind: 'confirm' } : requirement.rule, record) };
		} finally {
			t.cleanup();
		}
	};
	const blank = { state: 'verified', method: 'reviewed_original', conductedBy: '', conductedByMember: '', verifiedOn: checked, valueNumber: '', valueHours: '', valueDate: '', expiresOn: '', notes: '' };

	it.each([
		['confirm', 'dmc', { requirementId: 'dmc.age' }, {}, ''],
		['an item', 'dmc', { requirementId: 'dmc.specialties.deep' }, {}, ''],
		['min_number', 'dmc', { requirementId: 'dmc.dives', valueNumber: 0 }, { valueNumber: '0' }, 'Number of dives: 0. '],
		['logbook', 'dmc', { requirementId: 'dmc.graduation_dives', valueNumber: 52, valueHours: '25.35' }, { valueNumber: '52', valueHours: '25.35' }, 'Number of dives: 52. Underwater: 25.35 h. '],
		['logbook without hours', 'dmc', { requirementId: 'dmc.graduation_dives', valueNumber: 61 }, { valueNumber: '61' }, 'Number of dives: 61. '],
		['months_since', 'idc', { requirementId: 'idc.certified_6_months', valueDate: '2024-03-10' }, { valueDate: '2024-03-10' }, 'Initial certification date: 2024-03-10. '],
		['completed_on', 'dmc', { requirementId: 'dmc.completed.open', valueDate: '2026-11-02' }, { valueDate: '2026-11-02' }, 'Date open water training was completed: 2026-11-02. '],
		['current_until', 'dmc', { requirementId: 'dmc.first_aid', expiresOn: '2027-08-09' }, { expiresOn: '2027-08-09' }, 'Expires: 2027-08-09. '],
		['medical', 'dmc', { requirementId: 'paper.medical', valueDate: '2026-10-03', expiresOn: '2027-04-05' }, { valueDate: '2026-10-03', expiresOn: '2027-04-05' }, 'Physician approval date: 2026-10-03. Expires: 2027-04-05. '],
		['medical without an expiry', 'dmc', { requirementId: 'paper.medical', valueDate: '2026-10-03' }, { valueDate: '2026-10-03' }, 'Physician approval date: 2026-10-03. ']
	] as [string, string, Partial<VerificationInput>, object, string][])('starts from the saved values: %s', (_, track, input, expected, said) => {
		const { form, said: line } = reopen(track, { notes: 'Seen in person', ...input });
		expect(form).toEqual({ ...blank, notes: 'Seen in person', ...expected });
		expect(line).toBe(`Saved as verified. ${said}Proof checked on: ${checked}.`);
	});

	it('starts from the saved values: attend_within, with who conducted it', () => {
		const { form } = reopen('iec', { requirementId: 'iec.idc_completion', method: 'external_record', conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777', valueDate: '2026-11-01' }, true);
		expect(form).toEqual({ ...blank, method: 'external_record', conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777', valueDate: '2026-11-01' });
	});

	it('starts afresh when nothing is saved or the last record was not accepted, and keeps why something does not apply', () => {
		const { pack } = setup();
		const { requirement } = findRequirement(pack, 'dmc.dives')!;
		const fresh = { ...blank, method: '', verifiedOn: today };
		expect(startingValues(undefined, requirement, undefined, today)).toEqual(fresh);
		for (const state of ['received', 'requires_correction', 'pending'] as const) {
			expect(reopen('dmc', { requirementId: 'dmc.dives', state, valueNumber: 40, notes: 'Page 2 is missing' }).form, state).toEqual(fresh);
		}
		const set = reopen('dmc', { requirementId: 'paper.member_agreement', state: 'not_applicable', notes: 'Not a member' });
		expect(set).toEqual({ form: { ...fresh, state: 'not_applicable', notes: 'Not a member' }, said: 'Saved as not applicable.' });
	});

	it.each([
		['idc', 'idc.certified_6_months', 'initial certification date'],
		['dmc', 'dmc.completed.open', 'date open water training was completed'],
		['dmc', 'paper.medical', 'physician approval date'],
		['iec', 'iec.idc_completion', 'IDC completion date']
	])('refuses a date after the day the proof was checked: %s %s', (track, requirementId, label) => {
		const { db, pack, c } = setup(track);
		const t = tempDir();
		try {
			const record = (valueDate: string) =>
				recordVerification(
					db, pack, c.id,
					v({ requirementId, valueDate, verifiedOn: checked, method: 'external_record', conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777', documentIds: [doc(db, t.dir, c.personId, valueDate).id] }),
					actor, now, today
				);
			expect(() => record('2026-12-21')).toThrow(expect.objectContaining({ field: 'valueDate', message: expect.stringContaining(`The ${label} (2026-12-21) cannot be after the day you checked the proof (${checked}).`) }));
			expect(history(db, c.id, [requirementId])).toEqual([]);
			record(checked);
			expect(latestVerifications(db, c.id).get(requirementId)).toMatchObject({ valueDate: checked, verifiedOn: checked });
		} finally {
			t.cleanup();
		}
	});

	it('lets a credential expire before or after the day it was checked', () => {
		expect(reopen('dmc', { requirementId: 'dmc.first_aid', expiresOn: '2026-12-01' }).form.expiresOn).toBe('2026-12-01');
		expect(reopen('dmc', { requirementId: 'dmc.first_aid', expiresOn: '2028-12-01' }).form.expiresOn).toBe('2028-12-01');
	});

	it('still loads a record saved with its dates the wrong way round', () => {
		const { db, pack, c } = setup('idc');
		const requirementId = 'idc.certified_6_months';
		recordVerification(db, pack, c.id, v({ requirementId, valueDate: '2024-03-10' }), actor, now, today);
		// Written as an older version would have: records cannot be changed.
		db.prepare(`INSERT INTO verifications SELECT 'old', enrollment_id, requirement_id, pack_id, pack_version, state, value_number, '2026-12-28', expires_on, verifier, verifier_member, method, '2024-03-10',
			notes, reason, '2026-12-29T16:00:00Z', recorded_by, id, conducted_by, conducted_by_member, value_minutes FROM verifications`).run();
		const record = latestVerifications(db, c.id).get(requirementId)!;
		expect(checkedTooEarly(record)).toBe(true);
		const { requirement } = findRequirement(pack, requirementId)!;
		expect(startingValues(record, requirement, undefined, today)).toMatchObject({ valueDate: '2026-12-28', verifiedOn: '2024-03-10' });
	});
});

describe('training requirements', () => {
	it('records the graduation logbook with its time underwater, and completion dates', () => {
		const { db, pack, c } = setup();
		const logbook = (over: Partial<VerificationInput>) => recordVerification(db, pack, c.id, v({ requirementId: 'dmc.graduation_dives', ...over }), actor, now, today);
		expect(() => logbook({})).toThrow(/number of dives/);
		expect(() => logbook({ valueNumber: 50.5 })).toThrow(/number of dives/);
		expect(() => logbook({ valueNumber: 50, valueHours: 'many' })).toThrow(/hours underwater/);
		logbook({ valueNumber: 50, valueHours: '25.5' });
		expect(latestVerifications(db, c.id).get('dmc.graduation_dives')).toMatchObject({ valueNumber: 50, valueMinutes: 1530 });
		logbook({ valueNumber: 60, valueHours: '', reason: 'Recounted' });
		expect(latestVerifications(db, c.id).get('dmc.graduation_dives')).toMatchObject({ valueNumber: 60, valueMinutes: null });

		const completed = v({ requirementId: 'dmc.completed.open' });
		expect(() => recordVerification(db, pack, c.id, completed, actor, now, today)).toThrow(/date open water training was completed/);
		recordVerification(db, pack, c.id, { ...completed, valueDate: today }, actor, now, today);
	});

	it('refuses to verify by hand what is measured from the training log', () => {
		const { db, pack, c } = setup();
		expect(() => recordVerification(db, pack, c.id, v({ requirementId: 'dmc.hours.total' }), actor, now, today)).toThrow(/training log/);
		const iec = enroll(db, pack, 'iec', 'B');
		expect(() => recordVerification(db, pack, iec.id, v({ requirementId: 'iec.supervised_hours', valueNumber: 40 }), actor, now, today)).toThrow(/training log/);
	});
});

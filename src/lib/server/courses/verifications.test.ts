import { describe, expect, it } from 'vitest';
import { saveDocument } from '../documents/store.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { enroll, world } from '../testing/world.ts';
import { createEnrollment, setEnrollmentStatus } from './enrollments.ts';
import { VerificationError, evidenceFor, history, latestVerifications, recordVerification, type Actor, type VerificationInput } from './verifications.ts';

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

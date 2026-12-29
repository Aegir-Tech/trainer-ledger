import { describe, expect, it } from 'vitest';
import { saveDocument } from '../documents/store.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { world } from '../testing/world.ts';
import { createCandidate } from './candidates.ts';
import { VerificationError, evidenceFor, history, latestVerifications, recordVerification, type VerificationInput } from './verifications.ts';

const now = new Date('2026-12-29T15:00:00Z');
const today = '2026-12-29';
const setup = (track = 'dmc') => {
	const w = world();
	const c = createCandidate(w.db, w.pack, { fullName: 'A', email: '', phone: '', memberNumber: '', track, notes: '' }, 'trainer', now);
	return { ...w, c };
};
const v = (over: Partial<VerificationInput> = {}): VerificationInput => ({
	requirementId: 'dmc.age',
	state: 'verified',
	verifier: 'Pat Trainer',
	verifierMember: '',
	method: 'reviewed_original',
	verifiedOn: today,
	valueNumber: null,
	valueDate: null,
	expiresOn: null,
	notes: '',
	reason: '',
	documentIds: [],
	...over
});

describe('recordVerification', () => {
	it('records a verification and exposes it as the latest', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v(), 'trainer', now, today);
		const latest = latestVerifications(db, c.id).get('dmc.age');
		expect(latest).toMatchObject({ state: 'verified', verifier: 'Pat Trainer', verifiedOn: today });
	});

	it('keeps communicated, received and verified as separate states in history', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v({ state: 'received', verifier: '', method: '', verifiedOn: null }), 'trainer', now, today);
		recordVerification(db, pack, c.id, v(), 'trainer', new Date('2026-12-29T16:00:00Z'), today);
		expect(history(db, c.id, ['dmc.age']).map((h) => h.state)).toEqual(['verified', 'received']);
	});

	it('requires a reason to change a verified record, and keeps the prior record', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v({ requirementId: 'dmc.dives', valueNumber: 45 }), 'trainer', now, today);
		const change = v({ requirementId: 'dmc.dives', valueNumber: 38 });
		expect(() => recordVerification(db, pack, c.id, change, 'trainer', now, today)).toThrow(/reason/);
		recordVerification(db, pack, c.id, { ...change, reason: 'Recounted logbook' }, 'trainer', new Date('2026-12-29T17:00:00Z'), today);
		const h = history(db, c.id, ['dmc.dives']);
		expect(h.map((x) => [x.valueNumber, x.reason])).toEqual([
			[38, 'Recounted logbook'],
			[45, '']
		]);
		expect(h[0].supersedesId).toBe(h[1].id);
	});

	it('validates the fields each rule needs', () => {
		const { db, pack, c } = setup();
		const bad = (over: Partial<VerificationInput>) => () => recordVerification(db, pack, c.id, v(over), 't', now, today);
		expect(bad({ requirementId: 'idc.dives' })).toThrow(/does not apply/);
		expect(bad({ requirementId: 'nope' })).toThrow(/does not apply/);
		expect(bad({ verifier: '' })).toThrow(/verifier/i);
		expect(bad({ verifiedOn: '2027-01-01' })).toThrow(/future/);
		expect(bad({ method: '' })).toThrow(/how/i);
		expect(bad({ requirementId: 'dmc.dives' })).toThrow(/number/);
		expect(bad({ requirementId: 'dmc.dives', valueNumber: -1 })).toThrow(/number/);
		expect(bad({ requirementId: 'dmc.first_aid' })).toThrow(/expiration/);
		expect(bad({ requirementId: 'paper.medical' })).toThrow(/approval date/);
		expect(bad({ requirementId: 'paper.medical', valueDate: '2027-02-01' })).toThrow(/future/);
		expect(bad({ requirementId: 'dmc.specialties' })).toThrow(/each item/);
		expect(bad({ state: 'not_applicable' })).toThrow(/not applicable/);
		expect(bad({ requirementId: 'paper.member_agreement', state: 'not_applicable' })).toThrow(/reason|notes/i);
		expect(bad({ state: 'bogus' as never })).toThrow(/state/);
	});

	it('accepts item ids and not-applicable where allowed', () => {
		const { db, pack, c } = setup();
		recordVerification(db, pack, c.id, v({ requirementId: 'dmc.specialties.deep' }), 't', now, today);
		recordVerification(db, pack, c.id, v({ requirementId: 'paper.member_agreement', state: 'not_applicable', notes: 'Not an SDI member program' }), 't', now, today);
		const latest = latestVerifications(db, c.id);
		expect(latest.get('dmc.specialties.deep')?.state).toBe('verified');
		expect(latest.get('paper.member_agreement')?.state).toBe('not_applicable');
	});

	it('links evidence documents that belong to the candidate only', () => {
		const { db, pack, c } = setup();
		const other = createCandidate(db, pack, { fullName: 'B', email: '', phone: '', memberNumber: '', track: 'dmc', notes: '' }, 't', now);
		const t = tempDir();
		try {
			const mine = saveDocument(db, t.dir, { bytes: SAMPLE.png, originalName: 'a.png', docType: 'credential', note: '', uploader: 't', candidateId: c.id }, now);
			const theirs = saveDocument(db, t.dir, { bytes: SAMPLE.png, originalName: 'b.png', docType: 'credential', note: '', uploader: 't', candidateId: other.id }, now);
			expect(() => recordVerification(db, pack, c.id, v({ documentIds: [theirs.id] }), 't', now, today)).toThrow(/document/);
			const id = recordVerification(db, pack, c.id, v({ documentIds: [mine.id] }), 't', now, today);
			expect(evidenceFor(db, id).map((d) => d.id)).toEqual([mine.id]);
		} finally {
			t.cleanup();
		}
	});

	it('refuses an unknown candidate', () => {
		const { db, pack } = setup();
		expect(() => recordVerification(db, pack, 'missing', v(), 't', now, today)).toThrow(VerificationError);
	});
});

import { describe, expect, it } from 'vitest';
import { world } from '../testing/world.ts';
import { createCandidate } from './candidates.ts';
import { summarize } from './summary.ts';
import { latestVerifications, recordVerification, type VerificationInput } from './verifications.ts';

const actor = { user: 't', trainerName: 'Pat', trainerMember: '' };

const now = new Date('2026-12-29T15:00:00Z');
const today = '2026-12-29';
const v = (requirementId: string, over: Partial<VerificationInput> = {}): VerificationInput => ({
	requirementId,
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

describe('summarize', () => {
	it('groups statuses by category and counts what needs attention', () => {
		const { db, pack } = world();
		const c = createCandidate(db, pack, { fullName: 'A', email: '', phone: '', memberNumber: '', track: 'dmc', notes: '' }, 't', now);
		recordVerification(db, pack, c.id, v('dmc.age'), actor, now, today);
		recordVerification(db, pack, c.id, v('dmc.first_aid', { expiresOn: '2027-01-10' }), actor, now, today);
		recordVerification(db, pack, c.id, v('dmc.oxygen', { expiresOn: '2026-12-01' }), actor, now, today);
		recordVerification(db, pack, c.id, v('dmc.rescue', { state: 'received', method: '', verifiedOn: null }), actor, now, today);

		const s = summarize(pack, 'dmc', latestVerifications(db, c.id), today, 30, {});
		expect(s.prerequisites.map((r) => r.id)).toContain('dmc.dives');
		expect(s.paperwork.map((r) => r.id)).toContain('paper.medical');
		expect(s.expiring.map((r) => r.id)).toEqual(['dmc.first_aid']);
		expect(s.expired.map((r) => r.id)).toEqual(['dmc.oxygen']);
		expect(s.awaitingVerification.map((r) => r.id)).toEqual(['dmc.rescue']);
		const total = s.prerequisites.length + s.paperwork.length;
		expect(s.outstanding).toBe(total - 2);
	});
});

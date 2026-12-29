import { describe, expect, it } from 'vitest';
import { world } from '../testing/world.ts';
import { CandidateError, createCandidate, currentStandards, getCandidate, listCandidates, updateCandidate } from './candidates.ts';

const now = new Date('2026-12-29T15:00:00Z');
const input = { fullName: 'Alex Diver', email: 'alex@example.com', phone: '', memberNumber: '', track: 'dmc', notes: '' };

describe('createCandidate', () => {
	it('creates a candidate and records the standards decision', () => {
		const { db, pack } = world();
		const c = createCandidate(db, pack, input, 'trainer', now);
		expect(getCandidate(db, c.id)).toMatchObject({ fullName: 'Alex Diver', track: 'dmc', status: 'preparing' });
		expect(currentStandards(db, c.id)).toMatchObject({
			packId: 'sdi-part4',
			packVersion: '0127',
			packSha256: 'test-sha',
			decidedBy: 'trainer',
			reason: 'Assigned when the candidate was created'
		});
	});

	it('validates the name, track, email and lengths', () => {
		const { db, pack } = world();
		expect(() => createCandidate(db, pack, { ...input, fullName: ' ' }, 't', now)).toThrow(CandidateError);
		expect(() => createCandidate(db, pack, { ...input, track: 'owd' }, 't', now)).toThrow(/track/);
		expect(() => createCandidate(db, pack, { ...input, email: 'not-an-email' }, 't', now)).toThrow(/email/);
		expect(() => createCandidate(db, pack, { ...input, notes: 'x'.repeat(2001) }, 't', now)).toThrow(/2000/);
		expect(listCandidates(db)).toEqual([]);
	});
});

describe('updateCandidate', () => {
	it('changes contact details, status and notes', () => {
		const { db, pack } = world();
		const c = createCandidate(db, pack, input, 't', now);
		updateCandidate(db, c.id, { ...input, fullName: 'Alex Q. Diver', status: 'in_training', notes: 'Prefers mornings' }, new Date('2026-12-30T00:00:00Z'));
		expect(getCandidate(db, c.id)).toMatchObject({ fullName: 'Alex Q. Diver', status: 'in_training', notes: 'Prefers mornings', updatedAt: '2026-12-30T00:00:00.000Z' });
		expect(() => updateCandidate(db, c.id, { ...input, status: 'graduated' }, now)).toThrow(/status/);
		expect(() => updateCandidate(db, 'missing', { ...input, status: 'preparing' }, now)).toThrow(/not found/);
	});
});

describe('listCandidates', () => {
	it('filters by name or email text, track and status, sorted by name', () => {
		const { db, pack } = world();
		createCandidate(db, pack, { ...input, fullName: 'Zoe Reef', email: 'zoe@example.com' }, 't', now);
		createCandidate(db, pack, { ...input, fullName: 'Ben Kelp', email: 'ben@example.com', track: 'idc' }, 't', now);
		createCandidate(db, pack, input, 't', now);
		expect(listCandidates(db).map((c) => c.fullName)).toEqual(['Alex Diver', 'Ben Kelp', 'Zoe Reef']);
		expect(listCandidates(db, { track: 'idc' }).map((c) => c.fullName)).toEqual(['Ben Kelp']);
		expect(listCandidates(db, { q: 'ZOE@' }).map((c) => c.fullName)).toEqual(['Zoe Reef']);
		expect(listCandidates(db, { q: '%' })).toEqual([]);
		expect(listCandidates(db, { status: 'completed' })).toEqual([]);
	});
});

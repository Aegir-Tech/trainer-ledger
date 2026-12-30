import { describe, expect, it } from 'vitest';
import type { Requirement } from './pack.ts';
import { evaluate, isOutstanding, type Latest } from './evaluate.ts';

const asOf = '2026-12-29';
const req = (rule: Requirement['rule'], extra: Partial<Requirement> = {}): Requirement => ({
	id: 'r',
	tracks: ['dmc'],
	category: 'prerequisite',
	label: 'R',
	rule,
	evidence: '',
	source: '',
	...extra
});
const verified = (over: Partial<Latest> = {}): Latest => ({
	state: 'verified',
	valueNumber: null,
	valueMinutes: null,
	valueDate: null,
	expiresOn: null,
	verifiedOn: '2026-12-01',
	verifier: 'T',
	...over
});
const one = (r: Requirement, v?: Latest, warnDays = 30) => evaluate(r, new Map(v ? [[r.id, v]] : []), asOf, warnDays);

describe('evaluate: workflow states', () => {
	it('separates not received, received and needs-correction from verified', () => {
		const r = req({ kind: 'confirm' });
		expect(one(r).state).toBe('pending');
		expect(one(r, verified({ state: 'pending' })).state).toBe('pending');
		expect(one(r, verified({ state: 'received' })).state).toBe('received');
		expect(one(r, verified({ state: 'requires_correction' })).state).toBe('needs_correction');
		expect(one(r, verified()).state).toBe('met');
	});

	it('counts not-applicable only where the requirement allows it', () => {
		expect(one(req({ kind: 'confirm' }, { allowNotApplicable: true }), verified({ state: 'not_applicable' })).state).toBe('not_applicable');
		expect(one(req({ kind: 'confirm' }), verified({ state: 'not_applicable' })).state).toBe('needs_correction');
	});
});

describe('evaluate: min_number', () => {
	const r = req({ kind: 'min_number', min: 40, unit: 'dives' });
	it('meets the threshold at exactly the minimum', () => {
		expect(one(r, verified({ valueNumber: 40 })).state).toBe('met');
		expect(one(r, verified({ valueNumber: 39 }))).toMatchObject({ state: 'not_met', detail: '39 of 40 dives' });
		expect(one(r, verified({ valueNumber: 52 })).detail).toBe('52 dives');
	});
});

describe('evaluate: months_since', () => {
	const r = req({ kind: 'months_since', months: 6, dateLabel: 'Initial certification date' });
	it('is met from exactly six months after the date', () => {
		expect(one(r, verified({ valueDate: '2026-06-29' })).state).toBe('met');
		expect(one(r, verified({ valueDate: '2026-06-30' }))).toMatchObject({ state: 'not_met', detail: 'Eligible from 2026-12-30' });
	});
});

describe('evaluate: current_until', () => {
	const r = req({ kind: 'current_until' });
	it('is current through its expiry date, warns inside the lead time, then expires', () => {
		expect(one(r, verified({ expiresOn: '2027-01-29' })).state).toBe('met');
		expect(one(r, verified({ expiresOn: '2027-01-28' }))).toMatchObject({ state: 'expiring', detail: 'Expires 2027-01-28 (30 days)' });
		expect(one(r, verified({ expiresOn: '2026-12-29' })).state).toBe('expiring');
		expect(one(r, verified({ expiresOn: '2026-12-28' }))).toMatchObject({ state: 'expired', detail: 'Expired 2026-12-28' });
	});

	it('uses the configured lead time', () => {
		expect(one(r, verified({ expiresOn: '2027-01-28' }), 7).state).toBe('met');
	});

	it('treats a verified record without an expiry as needing correction', () => {
		expect(one(r, verified()).state).toBe('needs_correction');
	});
});

describe('evaluate: medical', () => {
	const r = req({ kind: 'medical', maxMonths: 12 });
	it('expires 12 months after approval under the local rule', () => {
		expect(one(r, verified({ valueDate: '2026-03-01' }))).toMatchObject({ state: 'met', detail: 'Current until 2027-03-01' });
		expect(one(r, verified({ valueDate: '2026-01-15' })).state).toBe('expiring');
		expect(one(r, verified({ valueDate: '2025-12-28' })).state).toBe('expired');
	});

	it('uses a shorter form expiry but never a longer one', () => {
		expect(one(r, verified({ valueDate: '2026-12-01', expiresOn: '2027-01-10' })).state).toBe('expiring');
		expect(one(r, verified({ valueDate: '2026-03-01', expiresOn: '2029-01-01' })).detail).toBe('Current until 2027-03-01');
	});

	it('rejects an approval date in the future or missing', () => {
		expect(one(r, verified({ valueDate: '2027-01-01' })).state).toBe('needs_correction');
		expect(one(r, verified()).state).toBe('needs_correction');
	});
});

describe('evaluate: attend_within', () => {
	const r = req({ kind: 'attend_within', months: 6, dateLabel: 'IDC completion date' });
	it('counts down to the IEC attendance deadline six calendar months after IDC completion', () => {
		expect(one(r, verified({ valueDate: '2026-10-01' }))).toMatchObject({ state: 'met', detail: 'Attend IEC by 2027-04-01' });
		expect(one(r, verified({ valueDate: '2026-07-15' }))).toMatchObject({ state: 'expiring', detail: 'Attend IEC by 2027-01-15 (17 days)' });
		expect(one(r, verified({ valueDate: '2026-06-28' }))).toMatchObject({ state: 'expired', detail: 'IEC attendance deadline passed 2026-12-28' });
	});

	it('is met once the IEC started inside the window, and flagged if it started late', () => {
		expect(evaluate(r, new Map([['r', verified({ valueDate: '2026-06-01' })]]), asOf, 30, { iecStartedOn: '2026-11-30' })).toMatchObject({
			state: 'met',
			detail: 'IEC started 2026-11-30, within the window'
		});
		expect(evaluate(r, new Map([['r', verified({ valueDate: '2026-05-01' })]]), asOf, 30, { iecStartedOn: '2026-11-30' })).toMatchObject({
			state: 'needs_correction',
			detail: 'IEC started 2026-11-30, after the 2026-11-01 deadline: review'
		});
	});

	it('needs the completion date', () => {
		expect(one(r, verified()).state).toBe('needs_correction');
	});
});

describe('evaluate: items', () => {
	const items = [
		{ id: 'r.a', label: 'A' },
		{ id: 'r.b', label: 'B' },
		{ id: 'r.c', label: 'C' }
	];
	const latest = (...ids: string[]) => new Map(ids.map((id) => [id, verified()]));

	it('all_items needs every item verified', () => {
		const r = req({ kind: 'all_items' }, { items });
		expect(evaluate(r, latest('r.a', 'r.b'), asOf, 30)).toMatchObject({ state: 'pending', detail: '2 of 3 verified' });
		expect(evaluate(r, latest('r.a', 'r.b', 'r.c'), asOf, 30).state).toBe('met');
		expect(evaluate(r, latest(), asOf, 30).items?.map((i) => i.state)).toEqual(['pending', 'pending', 'pending']);
	});

	it('at_least_items is met at exactly the minimum', () => {
		const r = req({ kind: 'at_least_items', min: 2 }, { items });
		expect(evaluate(r, latest('r.a'), asOf, 30)).toMatchObject({ state: 'pending', detail: '1 of 2 needed' });
		expect(evaluate(r, latest('r.a', 'r.c'), asOf, 30)).toMatchObject({ state: 'met', detail: '2 verified (2 needed)' });
	});
});

describe('isOutstanding', () => {
	it('is false only for met, expiring and not-applicable', () => {
		expect(['met', 'expiring', 'not_applicable'].map((s) => isOutstanding(s as never))).toEqual([false, false, false]);
		expect(['pending', 'received', 'not_met', 'expired', 'needs_correction'].map((s) => isOutstanding(s as never))).toEqual([true, true, true, true, true]);
	});
});

describe('evaluate: logbook and completion dates', () => {
	const logbook = req({ kind: 'logbook', options: [{ dives: 60 }, { dives: 50, hours: 25 }] });
	it('accepts either enough dives, or fewer dives with enough time underwater', () => {
		expect(one(logbook, verified({ valueNumber: 60 }))).toMatchObject({ state: 'met', detail: '60 dives' });
		expect(one(logbook, verified({ valueNumber: 59 })).state).toBe('not_met');
		expect(one(logbook, verified({ valueNumber: 50, valueMinutes: 1500 }))).toMatchObject({ state: 'met', detail: '50 dives, 25 h underwater' });
		expect(one(logbook, verified({ valueNumber: 50, valueMinutes: 1499 }))).toMatchObject({ state: 'not_met', detail: '50 dives, 24.98 h underwater' });
		expect(one(logbook, verified({ valueNumber: 49, valueMinutes: 9000 })).state).toBe('not_met');
		expect(one(logbook, verified()).state).toBe('needs_correction');
	});

	it('needs the date a category was completed', () => {
		const r = req({ kind: 'completed_on', hoursCategory: 'open', dateLabel: 'Date' });
		expect(one(r, verified({ valueDate: '2026-12-01' }))).toMatchObject({ state: 'met', detail: 'Completed 2026-12-01' });
		expect(one(r, verified()).state).toBe('needs_correction');
	});

	it('ignores a hand-made verification of something measured from the log', () => {
		expect(one(req({ kind: 'log_hours', minHours: 40 }), verified()).state).toBe('pending');
	});
});

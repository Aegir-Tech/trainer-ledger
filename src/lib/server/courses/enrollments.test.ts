import { describe, expect, it } from 'vitest';
import { createPerson } from '../people/people.ts';
import { world } from '../testing/world.ts';
import { EnrollmentError, createEnrollment, currentStandards, getEnrollment, listEnrollments, setEnrollmentStatus } from './enrollments.ts';

const now = new Date('2026-12-29T15:00:00Z');
const person = (db: ReturnType<typeof world>['db'], fullName = 'Alex Diver', email = 'alex@example.com') =>
	createPerson(db, { fullName, email, phone: '', memberNumber: 'SDI 1', notes: '' }, now);

describe('createEnrollment', () => {
	it('enrolls a person in a course and records the standards decision', () => {
		const { db, pack } = world();
		const p = person(db);
		const e = createEnrollment(db, pack, p.id, 'dmc', 'trainer', now);
		expect(getEnrollment(db, e.id)).toMatchObject({ personId: p.id, fullName: 'Alex Diver', memberNumber: 'SDI 1', track: 'dmc', status: 'preparing' });
		expect(currentStandards(db, e.id)).toMatchObject({ packId: pack.id, packVersion: pack.version, decidedBy: 'trainer' });
	});

	it('one person can take many courses', () => {
		const { db, pack } = world();
		const p = person(db);
		const dmc = createEnrollment(db, pack, p.id, 'dmc', 't', now);
		setEnrollmentStatus(db, dmc.id, 'completed', now);
		createEnrollment(db, pack, p.id, 'idc', 't', now);
		expect(listEnrollments(db, { personId: p.id }).map((e) => [e.track, e.status])).toEqual([
			['dmc', 'completed'],
			['idc', 'preparing']
		]);
	});

	it('refuses a second open enrollment in the same course, but allows a retake after it closes', () => {
		const { db, pack } = world();
		const p = person(db);
		const first = createEnrollment(db, pack, p.id, 'dmc', 't', now);
		expect(() => createEnrollment(db, pack, p.id, 'dmc', 't', now)).toThrow(/already/);
		setEnrollmentStatus(db, first.id, 'withdrawn', now);
		expect(createEnrollment(db, pack, p.id, 'dmc', 't', now).track).toBe('dmc');
	});

	it('validates the person and course', () => {
		const { db, pack } = world();
		expect(() => createEnrollment(db, pack, 'missing', 'dmc', 't', now)).toThrow(/Person not found/);
		const p = person(db);
		expect(() => createEnrollment(db, pack, p.id, 'owd', 't', now)).toThrow(EnrollmentError);
		expect(listEnrollments(db)).toEqual([]);
	});
});

describe('setEnrollmentStatus', () => {
	it('changes the status and validates it', () => {
		const { db, pack } = world();
		const e = createEnrollment(db, pack, person(db).id, 'dmc', 't', now);
		setEnrollmentStatus(db, e.id, 'in_training', new Date('2026-12-30T00:00:00Z'));
		expect(getEnrollment(db, e.id)).toMatchObject({ status: 'in_training', updatedAt: '2026-12-30T00:00:00.000Z' });
		expect(() => setEnrollmentStatus(db, e.id, 'graduated', now)).toThrow(/status/);
		expect(() => setEnrollmentStatus(db, 'missing', 'preparing', now)).toThrow(/not found/);
	});
});

describe('listEnrollments', () => {
	it('filters by course, status and search, ordered by name', () => {
		const { db, pack } = world();
		createEnrollment(db, pack, person(db, 'Zoe Reef', 'zoe@example.com').id, 'dmc', 't', now);
		createEnrollment(db, pack, person(db, 'Ben Kelp', 'ben@example.com').id, 'idc', 't', now);
		createEnrollment(db, pack, person(db).id, 'dmc', 't', now);
		expect(listEnrollments(db).map((e) => e.fullName)).toEqual(['Alex Diver', 'Ben Kelp', 'Zoe Reef']);
		expect(listEnrollments(db, { track: 'idc' }).map((e) => e.fullName)).toEqual(['Ben Kelp']);
		expect(listEnrollments(db, { q: 'ZOE@' }).map((e) => e.fullName)).toEqual(['Zoe Reef']);
		expect(listEnrollments(db, { q: '%' })).toEqual([]);
		expect(listEnrollments(db, { status: 'completed' })).toEqual([]);
	});
});

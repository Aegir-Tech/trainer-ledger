import { describe, expect, it } from 'vitest';
import { world } from '../testing/world.ts';
import { PersonError, createPerson, getPerson, listPeople, updatePerson } from './people.ts';

const now = new Date('2026-12-29T15:00:00Z');
const input = { fullName: 'Alex Diver', email: 'alex@example.com', phone: '', memberNumber: 'SDI 1', notes: '' };

describe('people', () => {
	it('creates and reads a person', () => {
		const { db } = world();
		const p = createPerson(db, input, now);
		expect(getPerson(db, p.id)).toMatchObject({ fullName: 'Alex Diver', email: 'alex@example.com', memberNumber: 'SDI 1', createdAt: now.toISOString() });
		expect(getPerson(db, 'missing')).toBeUndefined();
	});

	it('validates the name, email and lengths, saving nothing on error', () => {
		const { db } = world();
		expect(() => createPerson(db, { ...input, fullName: ' ' }, now)).toThrow(PersonError);
		expect(() => createPerson(db, { ...input, email: 'not-an-email' }, now)).toThrow(/email/);
		expect(() => createPerson(db, { ...input, phone: 'x'.repeat(41) }, now)).toThrow(/40/);
		expect(() => createPerson(db, { ...input, notes: 'x'.repeat(2001) }, now)).toThrow(/2000/);
		expect(listPeople(db)).toEqual([]);
	});

	it('updates details', () => {
		const { db } = world();
		const p = createPerson(db, input, now);
		updatePerson(db, p.id, { ...input, fullName: 'Alex Q. Diver', notes: 'Prefers mornings' }, new Date('2026-12-30T00:00:00Z'));
		expect(getPerson(db, p.id)).toMatchObject({ fullName: 'Alex Q. Diver', notes: 'Prefers mornings', updatedAt: '2026-12-30T00:00:00.000Z' });
		expect(() => updatePerson(db, 'missing', input, now)).toThrow(/not found/);
	});

	it('lists by name and searches name, email and member number literally', () => {
		const { db } = world();
		createPerson(db, { ...input, fullName: 'Zoe Reef', email: 'zoe@example.com', memberNumber: 'SDI 9' }, now);
		createPerson(db, { ...input, fullName: 'ben kelp', email: 'ben@example.com' }, now);
		createPerson(db, input, now);
		expect(listPeople(db).map((p) => p.fullName)).toEqual(['Alex Diver', 'ben kelp', 'Zoe Reef']);
		expect(listPeople(db, { q: 'ZOE@' }).map((p) => p.fullName)).toEqual(['Zoe Reef']);
		expect(listPeople(db, { q: 'sdi 9' }).map((p) => p.fullName)).toEqual(['Zoe Reef']);
		expect(listPeople(db, { q: '%' })).toEqual([]);
	});
});

import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

/** A problem with the input the user can fix; its message is safe to show. */
export class PersonError extends Error {}

/** Someone the trainer teaches. Holds contact details and documents; each course they take is an enrollment. */
export interface Person {
	id: string;
	fullName: string;
	email: string;
	phone: string;
	memberNumber: string;
	notes: string;
	createdAt: string;
	updatedAt: string;
}

export interface PersonInput {
	fullName: string;
	email: string;
	phone: string;
	memberNumber: string;
	notes: string;
}

interface Row {
	id: string;
	full_name: string;
	email: string;
	phone: string;
	member_number: string;
	notes: string;
	created_at: string;
	updated_at: string;
}

const toPerson = (r: Row): Person => ({
	id: r.id,
	fullName: r.full_name,
	email: r.email,
	phone: r.phone,
	memberNumber: r.member_number,
	notes: r.notes,
	createdAt: r.created_at,
	updatedAt: r.updated_at
});

function clean(input: PersonInput): PersonInput {
	const fullName = input.fullName.trim();
	const email = input.email.trim();
	if (!fullName || fullName.length > 120) throw new PersonError('Enter a name of up to 120 characters.');
	if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) throw new PersonError('Enter a valid email address or leave it blank.');
	if (input.phone.trim().length > 40 || input.memberNumber.trim().length > 40) throw new PersonError('Phone and member number are limited to 40 characters.');
	if (input.notes.length > 2000) throw new PersonError('Notes are limited to 2000 characters.');
	return { fullName, email, phone: input.phone.trim(), memberNumber: input.memberNumber.trim(), notes: input.notes.trim() };
}

export function createPerson(db: DatabaseSync, input: PersonInput, now: Date): Person {
	const p = clean(input);
	const id = randomUUID();
	const at = now.toISOString();
	db.prepare(
		`INSERT INTO people (id, full_name, email, phone, member_number, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
	).run(id, p.fullName, p.email, p.phone, p.memberNumber, p.notes, at, at);
	return getPerson(db, id)!;
}

export function updatePerson(db: DatabaseSync, id: string, input: PersonInput, now: Date): void {
	if (!getPerson(db, id)) throw new PersonError('Person not found.');
	const p = clean(input);
	db.prepare('UPDATE people SET full_name = ?, email = ?, phone = ?, member_number = ?, notes = ?, updated_at = ? WHERE id = ?').run(
		p.fullName,
		p.email,
		p.phone,
		p.memberNumber,
		p.notes,
		now.toISOString(),
		id
	);
}

export function getPerson(db: DatabaseSync, id: string): Person | undefined {
	const row = db.prepare('SELECT * FROM people WHERE id = ?').get(id) as Row | undefined;
	return row && toPerson(row);
}

export function listPeople(db: DatabaseSync, filter: { q?: string } = {}): Person[] {
	const q = filter.q?.trim().toLowerCase();
	const rows = q
		? db
				.prepare(
					`SELECT * FROM people WHERE instr(lower(full_name), ?) > 0 OR instr(lower(email), ?) > 0 OR instr(lower(member_number), ?) > 0
					 ORDER BY lower(full_name), created_at`
				)
				.all(q, q, q)
		: db.prepare('SELECT * FROM people ORDER BY lower(full_name), created_at').all();
	return (rows as unknown as Row[]).map(toPerson);
}

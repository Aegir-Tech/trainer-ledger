import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { migrate } from '../db/migrate.ts';
import { migrations } from '../db/migrations.ts';
import { authenticate, createOwner, hasOwner, ownerName } from './owner.ts';

let db: DatabaseSync;
beforeEach(() => {
	db = new DatabaseSync(':memory:');
	migrate(db, migrations);
});

describe('owner account', () => {
	it('starts with no owner', () => {
		expect(hasOwner(db)).toBe(false);
		expect(ownerName(db)).toBeNull();
	});

	it('creates exactly one owner', async () => {
		await createOwner(db, 'trainer', 'a long enough password');
		expect(hasOwner(db)).toBe(true);
		await expect(createOwner(db, 'other', 'another long password')).rejects.toThrow(/already/);
	});

	it('validates the username and password before creating', async () => {
		await expect(createOwner(db, '  ', 'a long enough password')).rejects.toThrow(/username/i);
		await expect(createOwner(db, 'trainer', 'short')).rejects.toThrow(/12/);
		expect(hasOwner(db)).toBe(false);
	});

	it('authenticates the owner, case-insensitive on username', async () => {
		await createOwner(db, 'Trainer', 'a long enough password');
		expect(ownerName(db)).toBe('Trainer');
		expect(await authenticate(db, 'trainer', 'a long enough password')).toBe(true);
		expect(await authenticate(db, 'trainer', 'wrong password!!')).toBe(false);
		expect(await authenticate(db, 'someone', 'a long enough password')).toBe(false);
	});

	it('fails authentication when no owner exists', async () => {
		expect(await authenticate(db, 'trainer', 'a long enough password')).toBe(false);
	});
});

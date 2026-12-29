import { describe, expect, it } from 'vitest';
import { hashPassword, passwordProblem, verifyPassword } from './password.ts';

describe('password hashing', () => {
	it('verifies the right password and rejects a wrong one', async () => {
		const stored = await hashPassword('correct horse battery');
		expect(stored).toMatch(/^scrypt\$/);
		expect(stored).not.toContain('correct horse battery');
		expect(await verifyPassword('correct horse battery', stored)).toBe(true);
		expect(await verifyPassword('correct horse batterz', stored)).toBe(false);
	});

	it('salts each hash', async () => {
		expect(await hashPassword('same password here')).not.toBe(await hashPassword('same password here'));
	});

	it('rejects malformed stored values instead of throwing', async () => {
		expect(await verifyPassword('anything long', 'not-a-hash')).toBe(false);
		expect(await verifyPassword('anything long', 'scrypt$x$y$z$a$b')).toBe(false);
	});
});

describe('passwordProblem', () => {
	it('requires at least 12 characters', () => {
		expect(passwordProblem('short')).toMatch(/12/);
		expect(passwordProblem('twelve chars')).toBeNull();
	});

	it('caps length at 256', () => {
		expect(passwordProblem('a'.repeat(257))).toMatch(/256/);
	});
});

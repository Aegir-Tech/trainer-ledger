import { describe, expect, it } from 'vitest';
import { LoginThrottle } from './throttle.ts';

describe('LoginThrottle', () => {
	it('blocks a client after the allowed failures until the window passes', () => {
		const t = new LoginThrottle(3, 60_000);
		for (let i = 0; i < 3; i++) {
			expect(t.blockedFor('a', 0)).toBe(0);
			t.fail('a', 0);
		}
		expect(t.blockedFor('a', 1000)).toBe(59_000);
		expect(t.blockedFor('b', 1000)).toBe(0);
		expect(t.blockedFor('a', 60_001)).toBe(0);
	});

	it('clears a client after a success', () => {
		const t = new LoginThrottle(2, 60_000);
		t.fail('a', 0);
		t.succeed('a');
		t.fail('a', 0);
		expect(t.blockedFor('a', 0)).toBe(0);
	});
});

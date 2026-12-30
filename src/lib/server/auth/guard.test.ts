import { describe, expect, it } from 'vitest';
import { guard } from './guard.ts';

describe('guard', () => {
	it('always allows the health check', () => {
		expect(guard({ pathname: '/health', hasOwner: false, authenticated: false })).toBeNull();
	});

	it('sends everything to setup until an owner exists', () => {
		expect(guard({ pathname: '/', hasOwner: false, authenticated: false })).toBe('/setup');
		expect(guard({ pathname: '/login', hasOwner: false, authenticated: false })).toBe('/setup');
		expect(guard({ pathname: '/setup', hasOwner: false, authenticated: false })).toBeNull();
	});

	it('closes setup once an owner exists', () => {
		expect(guard({ pathname: '/setup', hasOwner: true, authenticated: false })).toBe('/login');
		expect(guard({ pathname: '/setup', hasOwner: true, authenticated: true })).toBe('/');
	});

	it('requires sign-in for every other page', () => {
		expect(guard({ pathname: '/', hasOwner: true, authenticated: false })).toBe('/login');
		expect(guard({ pathname: '/candidates/1', hasOwner: true, authenticated: false })).toBe('/login');
		expect(guard({ pathname: '/login', hasOwner: true, authenticated: false })).toBeNull();
	});

	it('lets an audience display through, and nothing that only resembles one', () => {
		const token = 'a'.repeat(43);
		const at = (pathname: string) => guard({ pathname, hasOwner: true, authenticated: false });
		expect(at(`/audience/${token}`)).toBeNull();
		expect(at(`/audience/${token}/state`)).toBeNull();
		for (const p of ['/audience', '/audience/', `/audience/${token}a`, `/audience/${token}/`, `/audience/${token}/notes`, `/audience/${token}/state/x`, `/x/audience/${token}`]) {
			expect(at(p), p).toBe('/login');
		}
	});

	it('with a sign-in provider, never offers setup and lets the callback through', () => {
		const at = (pathname: string, authenticated = false) => guard({ pathname, hasOwner: false, authenticated, provider: true });
		expect(at('/')).toBe('/login');
		expect(at('/setup')).toBe('/login');
		expect(at('/setup', true)).toBe('/');
		expect(at('/login')).toBeNull();
		expect(at('/auth/callback')).toBeNull();
		expect(at('/auth/callback/x')).toBe('/login');
		expect(guard({ pathname: '/auth/callback', hasOwner: true, authenticated: false })).toBe('/login');
	});

	it('lets a signed-in owner through and skips the login page', () => {
		expect(guard({ pathname: '/', hasOwner: true, authenticated: true })).toBeNull();
		expect(guard({ pathname: '/login', hasOwner: true, authenticated: true })).toBe('/');
	});
});

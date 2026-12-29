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

	it('lets a signed-in owner through and skips the login page', () => {
		expect(guard({ pathname: '/', hasOwner: true, authenticated: true })).toBeNull();
		expect(guard({ pathname: '/login', hasOwner: true, authenticated: true })).toBe('/');
	});
});

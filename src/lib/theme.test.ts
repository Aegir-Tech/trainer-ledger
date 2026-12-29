import { describe, expect, it } from 'vitest';
import { isDark, parseChoice } from './theme.ts';

describe('theme', () => {
	it('follows the system unless a choice is saved', () => {
		expect(isDark('system', true)).toBe(true);
		expect(isDark('system', false)).toBe(false);
		expect(isDark('light', true)).toBe(false);
		expect(isDark('dark', false)).toBe(true);
	});

	it('treats anything unknown as system', () => {
		expect(parseChoice('dark')).toBe('dark');
		expect(parseChoice('light')).toBe('light');
		expect(parseChoice(null)).toBe('system');
		expect(parseChoice('purple')).toBe('system');
	});
});

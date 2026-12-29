import { describe, expect, it } from 'vitest';
import { formatBytes, plural } from './format.ts';

describe('formatBytes', () => {
	it.each([
		[0, '0 B'],
		[999, '999 B'],
		[1536, '1.5 KB'],
		[25 * 1024 * 1024, '25.0 MB'],
		[3 * 1024 ** 3, '3.0 GB']
	])('%d -> %s', (n, text) => expect(formatBytes(n)).toBe(text));
});

describe('plural', () => {
	it('picks the singular only for one', () => {
		expect(plural(1, 'document')).toBe('1 document');
		expect(plural(0, 'document')).toBe('0 documents');
		expect(plural(2, 'document')).toBe('2 documents');
	});
});

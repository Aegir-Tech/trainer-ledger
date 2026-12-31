import { describe, expect, it } from 'vitest';
import { areaText } from './forms.ts';

describe('areaText', () => {
	it('reads the same text however the browser sent its line breaks', () => {
		const data = new FormData();
		data.set('crlf', '\r\nOne\r\n\r\nTwo ');
		data.set('lf', '\nOne\n\nTwo ');
		expect(areaText(data, 'crlf')).toBe('\nOne\n\nTwo ');
		expect(areaText(data, 'lf')).toBe('\nOne\n\nTwo ');
		expect(areaText(data, 'missing')).toBe('');
	});
});

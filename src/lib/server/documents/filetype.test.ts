import { describe, expect, it } from 'vitest';
import { SAMPLE } from '../testing/fixtures.ts';
import { detectMediaType, safeDisplayName, contentDisposition } from './filetype.ts';

describe('detectMediaType', () => {
	it.each([
		['png', 'image/png'],
		['jpeg', 'image/jpeg'],
		['pdf', 'application/pdf'],
		['webp', 'image/webp'],
		['heic', 'image/heic']
	] as const)('recognises %s from its bytes', (kind, type) => {
		expect(detectMediaType(SAMPLE[kind])).toBe(type);
	});

	it('rejects SVG, HTML, empty and unknown content', () => {
		expect(detectMediaType(SAMPLE.svg)).toBeNull();
		expect(detectMediaType(SAMPLE.html)).toBeNull();
		expect(detectMediaType(Buffer.alloc(0))).toBeNull();
		expect(detectMediaType(Buffer.from('just some text'))).toBeNull();
	});

	it('does not trust a renamed file', () => {
		expect(detectMediaType(Buffer.from('<svg/>'))).toBeNull();
	});
});

describe('safeDisplayName', () => {
	it('drops directories, control characters and surrounding space', () => {
		expect(safeDisplayName('../../etc/passwd')).toBe('passwd');
		expect(safeDisplayName('C:\\Users\\me\\scan.pdf')).toBe('scan.pdf');
		expect(safeDisplayName(' medical\u0000\nform.pdf ')).toBe('medicalform.pdf');
	});

	it('falls back for empty names and caps length', () => {
		expect(safeDisplayName('')).toBe('document');
		expect(safeDisplayName('/')).toBe('document');
		expect(safeDisplayName('a'.repeat(300) + '.pdf').length).toBe(200);
	});
});

describe('contentDisposition', () => {
	it('quotes an ASCII fallback and encodes the real name', () => {
		expect(contentDisposition('attachment', 'Médical "form".pdf')).toBe(
			`attachment; filename="M_dical _form_.pdf"; filename*=UTF-8''M%C3%A9dical%20%22form%22.pdf`
		);
	});
});

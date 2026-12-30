import { describe, expect, it } from 'vitest';
import { MAX_NAME_LENGTH, defaultName, displayName, downloadName, isGenericName, parseName, type NameFacts } from './names.ts';

// Built from local parts, so the expected text is the same in every time zone.
const uploadedAt = new Date(2026, 11, 30, 9, 5, 7).toISOString();
const facts = (over: Partial<NameFacts> = {}): NameFacts => ({
	givenName: null,
	originalName: 'image.jpg',
	docType: 'logbook',
	mediaType: 'image/jpeg',
	uploadedAt,
	part: 1,
	parts: 1,
	...over
});

describe('isGenericName', () => {
	it.each([
		'image.jpg', 'Image.JPEG', 'image (3).jpg', 'image0.jpeg', 'photo.jpg', 'Photo 2.png', 'IMG_1234.HEIC', 'IMG_1234 2.heic', 'IMG_E1234.JPG', 'IMG-20261230-WA0003.jpg',
		'IMG_20261230_140501.jpg', 'PXL_20261230_140501234.jpg', 'PXL_20261230_140501234.PORTRAIT.jpg', 'PXL_20261230_140501234.MP.jpg', '20261230_140501.jpg', 'DSC_0001.JPG', 'DSC00012.JPG', 'P1010001.JPG',
		'Screenshot 2026-12-30 at 2.05.01 PM.png', 'Screenshot_20261230-140501.png', 'WhatsApp Image 2026-12-30 at 14.05.01.jpeg', 'Photo on 12-30-26 at 2.05 PM.jpg', '1798660410508.jpg',
		'64d1e0aa-1b2c-4d3e-8f90-123456789abc.jpg', 'document.pdf', 'Scan 1.pdf', 'scan0001.pdf', 'Scanned Document.pdf', 'Scanned Documents.pdf', 'Scanned Documents 2.pdf', 'document', 'unnamed.jpg'
	])('treats %s as saying nothing', (name) => expect(isGenericName(name)).toBe(true));

	it.each(['photo-id.jpg', 'IMG_1234 medical.jpg', 'imagery.jpg', 'c-card.png', 'medical.pdf', 'Scan of tracking sheet.pdf', '2026-12-30.pdf', '123456.pdf', 'PADI_1234.pdf', 'image front.jpg', 'photocopy.pdf'])(
		'keeps %s',
		(name) => expect(isGenericName(name)).toBe(false)
	);

	it('answers quickly for a long hostile name', () => {
		const start = performance.now();
		isGenericName('Screenshot 1' + ' at1'.repeat(47) + '!');
		isGenericName('image' + '1_'.repeat(97) + '!');
		expect(performance.now() - start).toBeLessThan(100);
	});
});

describe('displayName', () => {
	it('prefers the given name, then a meaningful file name', () => {
		expect(displayName(facts({ givenName: 'Card front' }))).toBe('Card front');
		expect(displayName(facts({ givenName: 'image' }))).toBe('image');
		expect(displayName(facts({ originalName: 'c-card.png' }))).toBe('c-card.png');
	});

	it('describes a camera photo by type and upload time', () => {
		expect(displayName(facts())).toBe('Logbook evidence, 2026-12-30 09:05:07');
		expect(displayName(facts({ docType: 'other' }))).toBe('Photo, 2026-12-30 09:05:07');
		expect(displayName(facts({ docType: 'other', originalName: 'scan.pdf', mediaType: 'application/pdf' }))).toBe('Document, 2026-12-30 09:05:07');
	});

	it('tells photos uploaded together apart', () => {
		expect(defaultName(facts({ part: 2, parts: 3 }))).toBe('Logbook evidence, 2026-12-30 09:05:07 (2 of 3)');
		expect(defaultName(facts({ originalName: 'front.jpg', part: 2, parts: 3 }))).toBe('front.jpg');
	});
});

describe('parseName', () => {
	it('trims, and reads blank as no name', () => {
		expect(parseName('  Médical form, page 1/2 ')).toEqual({ name: 'Médical form, page 1/2' });
		expect(parseName(' \n ')).toEqual({ name: null });
	});

	it('refuses control characters, direction overrides and long names', () => {
		for (const bad of ['a\u0000b', 'a\nb', 'a\tb', 'a\u202egpj.exe', 'a\u2028b']) expect(parseName(bad)).toHaveProperty('problem');
		expect(parseName('x'.repeat(MAX_NAME_LENGTH))).toEqual({ name: 'x'.repeat(MAX_NAME_LENGTH) });
		expect(parseName('x'.repeat(MAX_NAME_LENGTH + 1))).toEqual({ problem: 'Names can be at most 120 characters.' });
	});
});

describe('downloadName', () => {
	it.each([
		['c-card.png', 'image/png', 'c-card.png'],
		['Photo.JPEG', 'image/jpeg', 'Photo.JPEG'],
		['Card front', 'image/jpeg', 'Card front.jpg'],
		['Signed by Dr. Smith', 'application/pdf', 'Signed by Dr. Smith.pdf'],
		['Form.pdf', 'image/heic', 'Form.heic'],
		['Logbook evidence, 2026-12-30 09:05:07 (2 of 3)', 'image/webp', 'Logbook evidence, 2026-12-30 09-05-07 (2 of 3).webp'],
		['../../etc/passwd', 'image/png', '-..-etc-passwd.png'],
		['Front/back?', 'image/png', 'Front-back-.png'],
		['...', 'application/pdf', 'document.pdf'],
		['half \ud83d', 'image/png', 'half \ufffd.png'],
		['notes', 'text/plain', 'notes']
	])('%s as %s becomes %s', (name, type, expected) => expect(downloadName(name, type)).toBe(expected));
});

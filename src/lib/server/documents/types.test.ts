import { describe, expect, it } from 'vitest';
import { isDocumentType, suggestDocumentType } from './types.ts';

describe('suggestDocumentType', () => {
	it('suggests the capture type for a requirement', () => {
		expect(suggestDocumentType('iec.idc_completion')).toBe('tracking_sheet');
		expect(suggestDocumentType('dmc.tracker')).toBe('tracking_sheet');
		expect(suggestDocumentType('iec.record_folder_received')).toBe('record_folder');
		expect(suggestDocumentType('paper.medical')).toBe('medical_clearance');
		expect(suggestDocumentType('dmc.dives')).toBe('logbook');
		expect(suggestDocumentType('idc.oxygen')).toBe('credential');
		expect(suggestDocumentType('iec.preparation')).toBe('other');
	});

	it('only accepts known types', () => {
		expect(isDocumentType('record_folder')).toBe(true);
		expect(isDocumentType('toString')).toBe(false);
	});
});

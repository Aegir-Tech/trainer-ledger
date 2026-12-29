import { describe, expect, it } from 'vitest';
import { addMonths, daysUntil, isIsoDate, localDate } from './dates.ts';

describe('isIsoDate', () => {
	it('accepts real calendar dates only', () => {
		expect(isIsoDate('2026-02-28')).toBe(true);
		expect(isIsoDate('2028-02-29')).toBe(true);
		expect(isIsoDate('2026-02-29')).toBe(false);
		expect(isIsoDate('2026-13-01')).toBe(false);
		expect(isIsoDate('26-01-01')).toBe(false);
		expect(isIsoDate('')).toBe(false);
	});
});

describe('addMonths', () => {
	it('adds months and clamps to the end of shorter months', () => {
		expect(addMonths('2026-01-15', 6)).toBe('2026-07-15');
		expect(addMonths('2026-08-31', 6)).toBe('2027-02-28');
		expect(addMonths('2027-08-31', 6)).toBe('2028-02-29');
		expect(addMonths('2026-12-29', 12)).toBe('2027-12-29');
		expect(addMonths('2026-07-15', -6)).toBe('2026-01-15');
	});
});

describe('daysUntil', () => {
	it('counts whole days between dates', () => {
		expect(daysUntil('2026-12-29', '2026-12-29')).toBe(0);
		expect(daysUntil('2026-12-29', '2027-01-28')).toBe(30);
		expect(daysUntil('2026-12-29', '2026-12-28')).toBe(-1);
		expect(daysUntil('2026-03-07', '2026-03-09')).toBe(2);
	});
});

describe('localDate', () => {
	it('formats a Date as its local calendar day', () => {
		expect(localDate(new Date(2026, 11, 29, 23, 59))).toBe('2026-12-29');
		expect(localDate(new Date(2026, 0, 5, 0, 0))).toBe('2026-01-05');
	});
});

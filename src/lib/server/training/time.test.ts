import { describe, expect, it } from 'vitest';
import { interval, isTime, moments, nextDate, serverTimeZone, zoned } from './time.ts';

const NY = 'America/New_York';

describe('moments', () => {
	it('finds the moment a clock showed a time, in winter and summer', () => {
		expect(moments('2026-01-15', '09:00', NY).map((m) => new Date(m).toISOString())).toEqual(['2026-01-15T14:00:00.000Z']);
		expect(moments('2026-07-15', '09:00', NY).map((m) => new Date(m).toISOString())).toEqual(['2026-07-15T13:00:00.000Z']);
		expect(moments('2026-07-15', '09:00', 'Asia/Kolkata').map((m) => new Date(m).toISOString())).toEqual(['2026-07-15T03:30:00.000Z']);
	});

	it('finds none in the skipped hour and two in the repeated one', () => {
		expect(moments('2026-03-08', '02:30', NY)).toEqual([]);
		expect(moments('2026-11-01', '01:30', NY).map((m) => new Date(m).toISOString())).toEqual(['2026-11-01T05:30:00.000Z', '2026-11-01T06:30:00.000Z']);
	});
});

describe('interval', () => {
	const span = (date: string, start: string, end: string, nextDay = false, minutes: number | null = null) => interval(date, start, end, nextDay, minutes, NY);

	it('measures an ordinary session and one past midnight', () => {
		expect(span('2026-06-01', '09:00', '11:45')).toMatchObject({ minutes: 165 });
		expect(span('2026-06-01', '22:30', '01:00', true)).toMatchObject({ minutes: 150 });
		expect(span('2026-12-31', '23:00', '00:30', true)).toMatchObject({ minutes: 90 });
	});

	it('never assumes that an earlier end time means the next day', () => {
		expect(span('2026-06-01', '14:00', '13:00')).toEqual({ problem: 'order' });
		expect(span('2026-06-01', '14:00', '14:00')).toEqual({ problem: 'order' });
	});

	it('counts the time that passed when the clocks change', () => {
		expect(span('2026-03-08', '01:00', '04:00')).toMatchObject({ minutes: 120 });
		expect(span('2026-10-31', '23:00', '04:00', true)).toMatchObject({ minutes: 360 });
	});

	it('reports a skipped time, and asks which when a repeated hour leaves the length open', () => {
		expect(span('2026-03-08', '02:30', '04:00')).toEqual({ problem: 'skipped', time: '02:30' });
		expect(span('2026-03-08', '01:00', '02:15')).toEqual({ problem: 'skipped', time: '02:15' });
		expect(span('2026-11-01', '00:30', '01:30')).toEqual({ problem: 'ambiguous', minutes: [60, 120] });
		expect(span('2026-11-01', '00:30', '01:30', false, 120)).toMatchObject({ minutes: 120, endsAt: Date.parse('2026-11-01T06:30:00Z') });
		expect(span('2026-11-01', '00:30', '01:30', false, 90)).toEqual({ problem: 'ambiguous', minutes: [60, 120] });
		// The clock ran from the first 01:50 to the second 01:10.
		expect(span('2026-11-01', '01:50', '01:10')).toMatchObject({ minutes: 20 });
	});

	it('refuses minutes that contradict the times', () => {
		expect(span('2026-06-01', '09:00', '10:00', false, 60)).toMatchObject({ minutes: 60 });
		expect(span('2026-06-01', '09:00', '10:00', false, 90)).toEqual({ problem: 'mismatch', minutes: 60 });
	});
});

it('handles dates, clock times and the server zone', () => {
	expect(nextDate('2026-12-31')).toBe('2027-01-01');
	expect(zoned(Date.parse('2026-12-29T03:00:00Z'), NY)).toEqual({ date: '2026-12-28', time: '22:00' });
	expect(['00:00', '23:59', '24:00', '9:00', ''].map(isTime)).toEqual([true, true, false, false, false]);
	expect(serverTimeZone()).toBeTruthy();
});

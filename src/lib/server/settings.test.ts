import { describe, expect, it } from 'vitest';
import { world } from './testing/world.ts';
import { getSettings, saveSettings } from './settings.ts';

describe('settings', () => {
	it('has defaults and saves trainer identity and the reminder lead time', () => {
		const { db } = world();
		expect(getSettings(db)).toEqual({ trainerName: '', trainerMember: '', warnDays: 30 });
		saveSettings(db, { trainerName: 'Pat Trainer', trainerMember: 'SDI 12345', warnDays: 45 });
		expect(getSettings(db)).toEqual({ trainerName: 'Pat Trainer', trainerMember: 'SDI 12345', warnDays: 45 });
	});

	it('rejects a lead time outside 0 to 365 days', () => {
		const { db } = world();
		expect(() => saveSettings(db, { trainerName: '', trainerMember: '', warnDays: 400 })).toThrow(/365/);
		expect(() => saveSettings(db, { trainerName: '', trainerMember: '', warnDays: 1.5 })).toThrow(/whole/);
	});
});

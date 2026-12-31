import { describe, expect, it } from 'vitest';
import { world } from '../testing/world.ts';
import { evaluate } from './evaluate.ts';
import { findRequirement } from './pack.ts';
import { hoursTable, hoursText, hoursValue, parseHours, type LogFact } from './training.ts';

const { pack } = world();
const fact = (over: Partial<LogFact>): LogFact => ({
	kind: 'session',
	verified: true,
	phase: 'dmc',
	category: 'open',
	minutes: 60,
	directMinutes: 0,
	professionalRole: 'instructor_trainer',
	activities: [],
	depth: null,
	depthUnit: '',
	lesson: '',
	subject: '',
	fullLesson: false,
	passed: false,
	...over
});
const hours = (h: number, direct: number, over: Partial<LogFact> = {}) => fact({ minutes: h * 60, directMinutes: direct * 60, ...over });
const status = (id: string, log: LogFact[]) => evaluate(findRequirement(pack, id)!.requirement, new Map(), '2026-12-29', 30, { log });
const met = (id: string, log: LogFact[]) => status(id, log).state === 'met';

describe('decimal hours', () => {
	it('never shows a minute short as the full amount', () => {
		expect(hoursText(2400)).toBe('40 h');
		expect(hoursText(2399)).toBe('39.98 h');
		expect(hoursText(20)).toBe('0.33 h');
		expect(hoursText(0)).toBe('0 h');
	});

	it('reads paper hours to the minute and refuses finer ones, which could round up to a minimum', () => {
		expect(parseHours('7.25')).toBe(435);
		expect(parseHours('7.33')).toBe(440);
		expect(parseHours('39.99')).toBe(2399);
		expect(parseHours('0')).toBe(0);
		for (let m = 0; m <= 6000; m++) if (parseHours(hoursValue(m)) !== m) expect.fail(`${m} minutes came back as ${hoursValue(m)} h`);
		for (const bad of ['39.995', '', '-1', '1e3', '7,5', 'x']) expect(parseHours(bad), bad).toBeUndefined();
	});
});

describe('DMC hours', () => {
	it('meets 40 total and 30 direct only at the exact minimums', () => {
		expect(met('dmc.hours.total', [hours(39, 0)])).toBe(false);
		expect(met('dmc.hours.total', [fact({ minutes: 2399 })])).toBe(false);
		expect(met('dmc.hours.total', [hours(39, 0), hours(1, 0, { category: 'academic' })])).toBe(true);
		expect(met('dmc.hours.direct', [hours(40, 29)])).toBe(false);
		expect(met('dmc.hours.direct', [hours(40, 30, { professionalRole: 'instructor' })])).toBe(true);
	});

	it('counts verified time only and says what is waiting', () => {
		expect(status('dmc.hours.total', [hours(10, 0), hours(30, 0, { verified: false })])).toMatchObject({
			state: 'pending',
			detail: '10 h of 40 h · 30 h waiting to be verified'
		});
	});

	it('never counts other time, dives or evaluations as hours', () => {
		const log = [hours(50, 50, { category: 'excluded' }), fact({ kind: 'activity', category: '', minutes: 3000 }), fact({ kind: 'evaluation', category: '', minutes: 3000 })];
		expect(status('dmc.hours.total', log).detail).toBe('0 h of 40 h');
	});

	it('is outstanding, never met, without a log', () => {
		expect(evaluate(findRequirement(pack, 'dmc.hours.total')!.requirement, new Map(), '2026-12-29', 30).state).toBe('pending');
	});
});

describe('IDC and IEC hours', () => {
	const idc = (h: number, d: number, over: Partial<LogFact> = {}) => hours(h, d, { phase: 'idc', ...over });
	const iec = (h: number, d: number) => hours(h, d, { phase: 'iec' });
	const credit = (h: number, verified = true) => fact({ kind: 'credit', category: '', phase: 'idc', minutes: h * 60, verified });

	it('measures 40 IDC, 10 IEC and 50 combined direct hours separately', () => {
		const log = [idc(45, 45), iec(9, 9)];
		expect(met('idc.hours.idc_direct', log)).toBe(true);
		expect(met('iec.supervised_hours', log)).toBe(true);
		expect(met('idc.hours.iec_direct', log)).toBe(false);
		expect(met('idc.hours.combined_direct', log)).toBe(true);
		expect(met('idc.hours.combined_direct', [idc(39, 39), iec(10, 10)])).toBe(false);
		expect(met('idc.hours.idc_direct', [idc(39, 39), iec(10, 10)])).toBe(false);
	});

	it('does not count direct time under a role the standard does not accept, and says so', () => {
		expect(status('idc.hours.idc_direct', [idc(40, 40, { professionalRole: 'instructor' })])).toMatchObject({
			state: 'pending',
			detail: "0 h of 40 h · 40 h not counted: the supervisor's role does not qualify"
		});
	});

	it('adds approved credit to the 100 hour total only', () => {
		const log = [idc(50, 40), iec(10, 10)];
		expect(met('idc.hours.total', log)).toBe(false);
		expect(met('idc.hours.total', [...log, credit(39)])).toBe(false);
		expect(met('idc.hours.total', [...log, credit(40)])).toBe(true);
		expect(status('idc.hours.total', [...log, credit(40, false)])).toMatchObject({ state: 'pending', detail: '60 h of 100 h · 40 h waiting to be verified' });
		expect(status('idc.hours.total', [credit(60)]).detail).toBe('40 h of 100 h · includes 40 h prior credit');
		expect(status('idc.hours.combined_direct', [credit(40)]).detail).toBe('0 h of 50 h');
	});
});

describe('dives and activities', () => {
	const dive = (over: Partial<LogFact> = {}) => fact({ kind: 'activity', category: '', activities: ['training_dive'], minutes: 20, depth: 40, depthUnit: 'm', ...over });

	it('counts a 20 minute dive but not a 19 minute, deeper or unmeasured one', () => {
		const nine = Array.from({ length: 9 }, () => dive());
		expect(met('dmc.training_dives', [...nine, dive()])).toBe(true);
		expect(met('dmc.training_dives', [...nine, dive({ depth: 130, depthUnit: 'ft' })])).toBe(true);
		for (const bad of [dive({ minutes: 19 }), dive({ depth: 40.1 }), dive({ depth: 131, depthUnit: 'ft' }), dive({ depth: null, depthUnit: '' })]) {
			expect(status('dmc.training_dives', [...nine, bad])).toMatchObject({ state: 'pending', detail: '9 of 10 · 1 recorded but not qualifying' });
		}
		expect(status('dmc.training_dives', [...nine, dive({ verified: false })]).detail).toBe('9 of 10 · 1 waiting to be verified');
	});

	it('lets one dive support several requirements, once each', () => {
		const log = [dive({ activities: ['training_dive', 'guided_dive', 'leadership'] })];
		for (const [id, of] of [['dmc.training_dives', 10], ['dmc.guided_dives', 4], ['dmc.leadership', 3], ['dmc.briefings', 5]] as const) {
			expect(status(id, log).detail).toBe(`${id === 'dmc.briefings' ? 0 : 1} of ${of}`);
		}
	});
});

describe('evaluations', () => {
	const ev = (over: Partial<LogFact>) => fact({ kind: 'evaluation', category: '', phase: 'idc', lesson: 'academic', subject: 'other', passed: true, minutes: null, ...over });

	it('needs four academic presentations with physics and physiology among them', () => {
		const log = [ev({ subject: 'physics' }), ev({}), ev({}), ev({ subject: 'physiology', passed: false })];
		expect(status('idc.eval.academic', log).detail).toBe('3 of 4 · 1 recorded but not qualifying');
		expect(met('idc.eval.physics', log)).toBe(true);
		expect(met('idc.eval.physiology', log)).toBe(false);
		expect(met('idc.eval.academic', [...log, ev({ subject: 'physiology' })])).toBe(true);
		expect(met('idc.eval.confined', Array.from({ length: 4 }, () => ev({ lesson: 'confined' })))).toBe(true);
		expect(met('idc.eval.open', Array.from({ length: 3 }, () => ev({ lesson: 'open' })))).toBe(false);
	});

	it('needs 15 minutes, full lessons and an instructor trainer for the IEC', () => {
		const iec = (over: Partial<LogFact>) => ev({ phase: 'iec', ...over });
		expect(met('iec.eval.academic', [iec({ minutes: 14 })])).toBe(false);
		expect(met('iec.eval.academic', [iec({})])).toBe(false);
		expect(met('iec.eval.academic', [iec({ minutes: 15 })])).toBe(true);
		expect(met('iec.eval.academic', [iec({ minutes: 15, professionalRole: 'course_director' })])).toBe(false);
		expect(met('iec.eval.confined', [iec({ lesson: 'confined' })])).toBe(false);
		expect(met('iec.eval.confined', [iec({ lesson: 'confined', fullLesson: true })])).toBe(true);
		expect(met('iec.eval.open', [ev({ lesson: 'open', fullLesson: true })])).toBe(false);
	});
});

it('lays out hours by category and phase, keeping paper, waiting, other and credit time apart', () => {
	const table = hoursTable(
		[
			hours(2, 1, { phase: 'idc', category: 'academic' }),
			hours(3, 3, { phase: 'idc', category: 'academic', kind: 'external_total' }),
			hours(1, 1, { phase: 'iec', category: 'academic' }),
			hours(4, 0, { phase: 'iec', category: 'open', verified: false }),
			hours(5, 5, { phase: 'idc', category: 'excluded' }),
			hours(6, 0, { kind: 'credit', category: '' }),
			hours(7, 0, { kind: 'credit', category: '', verified: false })
		],
		['idc', 'iec']
	);
	expect(table.rows[0].phases).toEqual([
		{ phase: 'idc', total: 300, direct: 240, imported: 180, waiting: 0 },
		{ phase: 'iec', total: 60, direct: 60, imported: 0, waiting: 0 }
	]);
	expect(table.rows[0].all).toMatchObject({ total: 360, direct: 300 });
	expect(table.totals.all).toEqual({ total: 360, direct: 300, imported: 180, waiting: 240 });
	expect(table.excluded.total).toBe(300);
	expect(table.credit).toEqual({ approved: 360, waiting: 420 });
});

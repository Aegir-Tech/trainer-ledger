import { expect, it } from 'vitest';
import { enroll, logInput, world } from '../testing/world.ts';
import { hoursTable } from '../standards/training.ts';
import { addEntries, correctEntry, entryHistory, getEntry, logFacts, removeEntry, verifyEntry, type LogInput } from './log.ts';
import { describeFacts, fromPresentation, historyView, hoursView, listItem, nextPart, readForm, toForm, usualProfessional } from './view.ts';

const NY = 'America/New_York';
const context = { actor: { user: 't', trainerName: 'Pat', trainerMember: '1' }, now: new Date('2026-12-29T15:00:00Z'), timeZone: NY };
const pat = { professional: 'Pat', professionalMember: '1', professionalRole: 'instructor_trainer' };
const setup = (track: string, ...inputs: LogInput[]) => {
	const { db, pack } = world();
	const c = enroll(db, pack, track);
	return { db, pack, c, ids: addEntries(db, [c.id], inputs, () => pack, context) };
};

/** Every kind of record, as typed. */
const samples: [string, LogInput][] = [
	['dmc', logInput({ phase: 'dmc', category: 'open', title: 'Navigation', startTime: '22:00', endTime: '01:00', nextDay: true, direct: true, ...pat })],
	['dmc', logInput({ phase: 'dmc', category: 'academic', title: 'Theory', minutes: '50' })],
	['dmc', logInput({ kind: 'activity', phase: 'dmc', title: 'Wreck', site: 'Lake', environment: 'Cold', activities: ['training_dive', 'briefing'], minutes: '30', depth: '60', depthUnit: 'ft', ...pat })],
	['idc', logInput({ kind: 'evaluation', phase: 'iec', lesson: 'open', title: 'Mask', result: 'more_work', score: '3', remediation: 'Repeat', fullLesson: true, ...pat })],
	['iec', logInput({ kind: 'external_total', phase: 'idc', category: 'open', coversFrom: '2026-10-01', onDate: '2026-11-01', hours: '7.33', directHours: '7.25', title: 'Sheet', ...pat })],
	['idc', logInput({ kind: 'credit', title: 'Divemaster', hours: '12.34', ...pat })]
];

it.each(samples)('puts a %s record back in the form without changing it: %#', (track, input) => {
	const { db, pack, ids } = setup(track, input);
	const back = { ...logInput({}), ...toForm(getEntry(db, ids[0])!) } as LogInput;
	expect(() => correctEntry(db, ids[0], 1, back, 'No change', () => pack, context)).toThrow(/Nothing was changed/);
});

it('describes only what was recorded', () => {
	const { db, ids } = setup('dmc', samples[2][1]);
	expect(describeFacts(getEntry(db, ids[0])!).map((r) => `${r.label}: ${r.value}`)).toEqual([
		'Phase: DMC',
		'When: 2026-12-01',
		'Shows: Training dive, Briefing or debriefing',
		'Activity: Wreck',
		'Length: 0.5 h (30 min)',
		'Depth: 60 feet',
		'Site: Lake',
		'Environment and conditions: Cold',
		'Took part as: Taking part as a student',
		'Instructor: Pat (1) Instructor Trainer'
	]);
});

it('sums a record up in one line', () => {
	const lines = samples.map(([track, input]) => {
		const { db, ids } = setup(track, input);
		return listItem(getEntry(db, ids[0])!).details;
	});
	expect(lines).toEqual([
		'DMC · Open water · 3 h · direct supervision',
		'DMC · Academic · 0.83 h',
		'DMC · Training dive · Briefing or debriefing · 30 min',
		'IEC · Open water lesson · More work needed',
		'IDC · Open water · 7.33 h · 7.25 h direct',
		'IDC · 12.33 h'
	]);
});

it('shows in the history what each revision changed', () => {
	const { db, pack, ids } = setup('dmc', samples[1][1]);
	verifyEntry(db, ids[0], 1, { method: 'observed', verifiedOn: '2026-12-29', documentIds: [] }, context);
	correctEntry(db, ids[0], 2, { ...samples[1][1], minutes: '45', site: 'Shop' }, 'Typed wrong', () => pack, context);
	removeEntry(db, ids[0], 3, 'Entered twice', context);
	const view = historyView(db, entryHistory(db, ids[0]));
	expect(view.map((h) => [h.title, h.reason, h.changes.length])).toEqual([['Removed', 'Entered twice', 0], ['Corrected', 'Typed wrong', 2], ['Verified', '', 0], ['Recorded', '', 7]]);
	expect(view[1].changes).toEqual([
		{ label: 'Time', from: '0.83 h (50 min)', to: '0.75 h (45 min)' },
		{ label: 'Site', from: 'blank', to: 'Shop' }
	]);
	expect(view[2]).toMatchObject({ verifier: 'Pat', method: 'I supervised or watched it myself' });
});

it('starts the next part where the last one ended, leaving what changed to be chosen', () => {
	const { db, ids } = setup('dmc', samples[0][1]);
	const next = nextPart(getEntry(db, ids[0])!);
	expect(next).toMatchObject({ onDate: '2026-12-02', startTime: '01:00', title: 'Navigation', ...pat });
	expect([next.category, next.direct, next.phase]).toEqual([undefined, undefined, undefined]);
});

it('takes only the times and presenter from a presentation', () => {
	const session = { startedAt: '2026-12-01T14:00:00Z', endedAt: '2026-12-01T15:30:00Z', presenter: 'Pat', presenterMember: '1' };
	expect(fromPresentation(session, 'Series 1', NY)).toEqual({ onDate: '2026-12-01', startTime: '09:00', endTime: '10:30', title: 'Series 1', professional: 'Pat', professionalMember: '1' });
	expect(fromPresentation({ ...session, endedAt: '2026-12-03T15:30:00Z' }, 'S', NY).endTime).toBe('');
	expect(fromPresentation({ ...session, endedAt: null }, 'S', NY).endTime).toBe('');
	expect(usualProfessional(world().db)).toEqual({ professional: '', professionalMember: '' });
});

it('reads the form as typed', () => {
	const data = new FormData();
	for (const [k, v] of [['kind', 'activity'], ['title', ' Wreck '], ['direct', 'on'], ['activities', 'briefing'], ['activities', 'leadership']]) data.append(k, v);
	expect(readForm(data)).toEqual(logInput({ kind: 'activity', title: 'Wreck', direct: true, activities: ['briefing', 'leadership'], onDate: '', participation: '' }));
});

it('lays out the hours as text with confirmed completion dates', () => {
	const { db, c } = setup('dmc', samples[0][1], { ...samples[1][1], separate: true });
	const view = hoursView(hoursTable(logFacts(db, c.id), ['dmc']), { open: '2026-12-20' });
	expect(view.phases).toEqual(['DMC']);
	expect(view.rows.map((r) => [r.label, r.completed, r.cells.length, r.cells[0].waiting])).toEqual([
		['Academic', null, 1, '0.83 h'],
		['Confined water', null, 1, null],
		['Open water', '2026-12-20', 1, '3 h'],
		['Total', null, 1, '3.83 h']
	]);
	const two = hoursView({ ...hoursTable([], ['idc', 'iec']), credit: { approved: 60, waiting: 30 } }, {});
	expect(two.rows[0].cells).toHaveLength(3);
	expect(two).toMatchObject({ credit: '1 h approved, 0.5 h waiting to be verified', excluded: null });
});

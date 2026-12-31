import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEnrollment, setEnrollmentStatus, type Enrollment } from '../courses/enrollments.ts';
import { recordVerification } from '../courses/verifications.ts';
import { enrollmentView } from '../courses/view.ts';
import { saveDocument } from '../documents/store.ts';
import { SAMPLE, tempDir } from '../testing/fixtures.ts';
import { enroll, logInput, world } from '../testing/world.ts';
import {
	LogError,
	addEntries,
	correctEntry,
	creditLimit,
	entryHistory,
	evidenceOf,
	getEntry,
	listEntries,
	logFacts,
	removeEntry,
	verifyEntry,
	whenText,
	type LogContext,
	type LogInput
} from './log.ts';

const NY = 'America/New_York';
const actor = { user: 'trainer', trainerName: 'Pat Trainer', trainerMember: 'SDI 12345' };
const context: LogContext = { actor, now: new Date('2026-12-29T15:00:00Z'), timeZone: NY };
const pat = { professional: 'Pat Trainer', professionalMember: 'SDI 12345', professionalRole: 'instructor_trainer' };
const jordan = { professional: 'Jordan Smith', professionalMember: 'SDI 777', professionalRole: 'instructor_trainer' };

let w: ReturnType<typeof world>;
let alex: Enrollment;
let dir: string;
let cleanup: () => void;
beforeEach(() => {
	w = world();
	alex = enroll(w.db, w.pack, 'dmc', 'Alex Diver');
	({ dir, cleanup } = tempDir());
});
afterEach(() => cleanup());

const session = (over: Partial<LogInput> = {}) =>
	logInput({ phase: 'dmc', category: 'open', title: 'Navigation', startTime: '09:00', endTime: '11:00', ...over });
const add = (input: LogInput, ...people: Enrollment[]) => addEntries(w.db, (people.length ? people : [alex]).map((p) => p.id), [input], () => w.pack, context);
const verify = (entryId: string, over: Partial<Parameters<typeof verifyEntry>[3]> = {}) =>
	verifyEntry(w.db, entryId, getEntry(w.db, entryId)!.revision, { method: 'observed', verifiedOn: '2026-12-29', documentIds: [], ...over }, context);
const correct = (entryId: string, input: LogInput, reason = 'Typed wrong') =>
	correctEntry(w.db, entryId, getEntry(w.db, entryId)!.revision, input, reason, () => w.pack, context);
const photo = (who: Enrollment) =>
	saveDocument(w.db, dir, { bytes: SAMPLE.png, originalName: 'sheet.png', docType: 'tracking_sheet', note: '', uploader: 't', personId: who.personId }, context.now).id;
const summary = (who: Enrollment) => {
	const view = enrollmentView(w.db, who, () => w.pack, context.now);
	if (!('summary' in view)) throw new Error('no pack');
	return view.summary;
};
const requirement = (who: Enrollment, id: string) => [...summary(who).training, ...summary(who).prerequisites].find((r) => r.id === id)!;

describe('recording hours', () => {
	it('stores the facts, waiting to be verified', () => {
		const [id] = add(session({ site: 'Lake', direct: true, ...pat, notes: 'Calm' }));
		expect(getEntry(w.db, id)).toMatchObject({
			state: 'pending',
			revision: 1,
			fullName: 'Alex Diver',
			minutes: 120,
			directMinutes: 120,
			startsAt: '2026-12-01T14:00:00.000Z',
			endsAt: '2026-12-01T16:00:00.000Z',
			timeZone: NY,
			professionalMember: 'SDI 12345',
			participation: 'student',
			verifier: '',
			recordedBy: 'trainer'
		});
	});

	it('takes a length instead of times, or a start and a length', () => {
		const [a] = add(session({ startTime: '', endTime: '', minutes: '45' }));
		expect(getEntry(w.db, a)).toMatchObject({ minutes: 45, startsAt: null, endTime: null });
		const [b] = add(session({ onDate: '2026-12-02', startTime: '23:30', endTime: '', minutes: '60' }));
		expect(getEntry(w.db, b)).toMatchObject({ minutes: 60, endTime: '00:30', nextDay: true });
		expect(whenText(getEntry(w.db, b)!)).toBe('2026-12-02, 23:30 to 00:30 the next day');
	});

	it.each([
		[{ onDate: '' }, /date/],
		[{ onDate: '2026-12-30' }, /future/],
		[{ onDate: '2026-12-29', startTime: '09:00', endTime: '10:30' }, /future/],
		[{ phase: 'idc' }, /phase/],
		[{ category: '' }, /category/],
		[{ title: ' ' }, /topic/],
		[{ participation: '' }, /took part/],
		[{ startTime: '', endTime: '' }, /times, or the minutes/],
		[{ startTime: '' }, /start time/],
		[{ endTime: '' }, /end time or the minutes/],
		[{ endTime: 'late' }, /end time/],
		[{ endTime: '08:00' }, /past midnight/],
		[{ minutes: '90' }, /120 minutes apart/],
		[{ minutes: '1.5' }, /whole number/],
		[{ startTime: '', endTime: '', minutes: '1441' }, /24 hours/],
		[{ endTime: '', minutes: '1441' }, /24 hours/],
		[{ endTime: '10:00', nextDay: true }, /24 hours/],
		[{ onDate: '2026-03-08', startTime: '02:30', endTime: '04:00' }, /went forward/],
		[{ onDate: '2026-03-08', startTime: '02:30', endTime: '', minutes: '30' }, /went forward/],
		[{ onDate: '2026-11-01', startTime: '00:30', endTime: '01:30' }, /60 or 120 minutes/],
		[{ direct: true }, /name of the supervising/],
		[{ direct: true, professional: 'Pat' }, /member number/],
		[{ direct: true, professional: 'Pat', professionalMember: '1' }, /role/],
		[{ notes: 'x'.repeat(1001) }, /too long/],
		[{ kind: 'evaluation' }, /does not apply/]
	] as [Partial<LogInput>, RegExp][])('refuses %o', (over, message) => {
		expect(() => add(session(over))).toThrow(message);
		expect(listEntries(w.db)).toEqual([]);
	});

	it('counts the time that passed when the clocks change overnight', () => {
		const [id] = add(session({ onDate: '2026-10-31', startTime: '23:00', endTime: '04:00', nextDay: true }));
		expect(getEntry(w.db, id)!.minutes).toBe(360);
	});
});

describe('time never counts twice', () => {
	it('refuses an overlap and names the person, record and way out', () => {
		add(session());
		expect(() => add(session({ startTime: '10:59', endTime: '12:00', category: 'academic' }))).toThrow(/overlaps "Navigation" for Alex Diver.*split the session/);
		add(session({ startTime: '11:00', endTime: '12:00', category: 'academic' }));
		add(session({ startTime: '08:00', endTime: '09:00' }));
	});

	it('looks across midnight and all of the person\'s courses, but not at other people', () => {
		add(session({ startTime: '22:00', endTime: '01:00', nextDay: true }));
		expect(() => add(session({ onDate: '2026-12-02', startTime: '00:30', endTime: '02:00' }))).toThrow(/overlaps/);
		const idc = createEnrollment(w.db, w.pack, alex.personId, 'idc', 't', context.now);
		expect(() => add(session({ phase: 'idc', startTime: '23:00', endTime: '23:30' }), idc)).toThrow(/overlaps/);
		add(session({ startTime: '22:00', endTime: '23:00' }), enroll(w.db, w.pack, 'dmc', 'Bo'));
	});

	it('tells the two hours of a clock change apart', () => {
		const night = { onDate: '2026-11-01', startTime: '01:00', endTime: '' };
		add(session({ ...night, minutes: '60' }));
		add(session({ onDate: '2026-11-01', startTime: '02:00', endTime: '03:00' }));
		expect(() => add(session({ ...night, minutes: '30' }))).toThrow(/overlaps/);
	});

	it('asks for confirmation when a record without times shares a day', () => {
		add(session());
		const loose = { startTime: '', endTime: '', minutes: '60' };
		expect(() => add(session(loose))).toThrow(/already has "Navigation".*Separate/);
		add(session({ ...loose, separate: true }));
		expect(() => add(session({ ...loose, minutes: '1300', separate: true }))).toThrow(/more than 24 hours/);
		add(session({ onDate: '2026-12-05', startTime: '23:00', endTime: '01:00', nextDay: true }));
		expect(() => add(session({ ...loose, onDate: '2026-12-06' }))).toThrow(/Separate/);
	});

	it('frees the time of a removed record', () => {
		const [id] = add(session());
		removeEntry(w.db, id, 1, 'Wrong person', context);
		add(session());
	});
});

describe('group entry', () => {
	it('gives each person their own record to verify', () => {
		const bo = enroll(w.db, w.pack, 'dmc', 'Bo Diver');
		const [a, b] = add(session({ direct: true, ...pat }), alex, bo, alex);
		expect(getEntry(w.db, a)!.groupId).toBe(getEntry(w.db, b)!.groupId);
		verify(a);
		expect([getEntry(w.db, a)!.state, getEntry(w.db, b)!.state]).toEqual(['verified', 'pending']);
		expect(requirement(alex, 'dmc.hours.direct').detail).toBe('2 h of 30 h');
		expect(requirement(bo, 'dmc.hours.direct').detail).toBe('0 h of 30 h · 2 h waiting to be verified');
	});

	it('saves nothing when one person has a clash, a closed course or a different track', () => {
		const bo = enroll(w.db, w.pack, 'dmc', 'Bo Diver');
		add(session(), bo);
		expect(() => add(session(), alex, bo)).toThrow(/Bo Diver/);
		expect(listEntries(w.db, { enrollmentId: alex.id })).toEqual([]);
		expect(() => add(session(), alex, enroll(w.db, w.pack, 'idc', 'Cy'))).toThrow(/phase/);
		setEnrollmentStatus(w.db, bo.id, 'completed', context.now);
		expect(() => add(session({ onDate: '2026-12-03' }), alex, bo)).toThrow(/closed/);
		expect(listEntries(w.db, { enrollmentId: alex.id })).toEqual([]);
	});

	it('needs somebody and something', () => {
		expect(() => addEntries(w.db, [], [session()], () => w.pack, context)).toThrow(/person/);
		expect(() => addEntries(w.db, [alex.id], [], () => w.pack, context)).toThrow(/category/);
		expect(() => addEntries(w.db, ['missing'], [session()], () => w.pack, context)).toThrow(LogError);
	});
});

describe('verification', () => {
	it('signs with the instructor from Settings and keeps the unverified revision', () => {
		const [id] = add(session({ direct: true, ...pat }));
		verify(id);
		expect(getEntry(w.db, id)).toMatchObject({ state: 'verified', verifier: 'Pat Trainer', verifierMember: 'SDI 12345', verifiedOn: '2026-12-29', method: 'observed' });
		expect(entryHistory(w.db, id).map((h) => h.state)).toEqual(['verified', 'pending']);
		expect(() => verify(id)).toThrow(/already verified/);
	});

	it('checks the method, date, verifier and revision', () => {
		const [id] = add(session());
		expect(() => verify(id, { method: '' })).toThrow(/how/);
		expect(() => verify(id, { verifiedOn: '' })).toThrow(/verification date/);
		expect(() => verify(id, { verifiedOn: '2026-12-30' })).toThrow(/future/);
		expect(() => verify(id, { verifiedOn: '2026-11-30' })).toThrow(/before/);
		const input = { method: 'observed', verifiedOn: '2026-12-29', documentIds: [] };
		expect(() => verifyEntry(w.db, id, 1, input, { ...context, actor: { ...actor, trainerName: ' ' } })).toThrow(/Settings/);
		expect(() => verifyEntry(w.db, id, 2, input, context)).toThrow(/changed since/);
		expect(() => verifyEntry(w.db, 'missing', 1, input, context)).toThrow(/not found/);
	});

	it('cannot claim to have watched what another trainer supervised', () => {
		const [id] = add(session({ direct: true, ...jordan }));
		expect(() => verify(id)).toThrow(/Jordan Smith/);
		verify(id, { method: 'paper_signoff' });
		const [own] = add(session({ onDate: '2026-12-02', professional: 'pat trainer' }));
		verify(own);
	});

	it('accepts only the person\'s own documents as evidence', () => {
		const [id] = add(session());
		const bo = enroll(w.db, w.pack, 'dmc', 'Bo');
		expect(() => verify(id, { documentIds: [photo(bo)] })).toThrow(/not found/);
		const doc = photo(alex);
		verify(id, { documentIds: [doc, doc] });
		expect(evidenceOf(w.db, getEntry(w.db, id)!.id).map((d) => d.id)).toEqual([doc]);
	});
});

describe('corrections', () => {
	it('does not count the line breaks of an older note as a change', () => {
		const [id] = add(session({ notes: 'One\r\n\r\nTwo' }));
		verify(id, { documentIds: [photo(alex)] });
		expect(getEntry(w.db, id)!.notes).toBe('One\r\n\r\nTwo');
		expect(() => correct(id, session({ notes: 'One\n\nTwo' }))).toThrow(/Nothing was changed/);
		expect(getEntry(w.db, id)!.state).toBe('verified');
		correct(id, session({ notes: 'One\nTwo' }));
		expect(getEntry(w.db, id)!.state).toBe('pending');
	});

	it('keeps the earlier values and reason, and takes the hours out until verified again', () => {
		const [id] = add(session());
		verify(id, { documentIds: [photo(alex)] });
		expect(requirement(alex, 'dmc.hours.total').detail).toBe('2 h of 40 h');
		expect(() => correct(id, session({ endTime: '10:00' }), ' ')).toThrow(/reason/);
		expect(() => correct(id, session({ endTime: '10:00' }), 'x'.repeat(501))).toThrow(/500/);
		expect(() => correct(id, session())).toThrow(/Nothing was changed/);
		correct(id, session({ endTime: '10:00' }), 'Finished early');
		expect(getEntry(w.db, id)).toMatchObject({ state: 'pending', minutes: 60, reason: 'Finished early', recordedBy: 'trainer', verifier: '' });
		expect(evidenceOf(w.db, getEntry(w.db, id)!.id)).toHaveLength(1);
		expect(requirement(alex, 'dmc.hours.total').detail).toBe('0 h of 40 h · 1 h waiting to be verified');
		expect(entryHistory(w.db, id).map((h) => [h.revision, h.state, h.minutes])).toEqual([[3, 'pending', 60], [2, 'verified', 120], [1, 'pending', 120]]);
	});

	it('cannot create an overlap, change the kind of record or overwrite a newer change', () => {
		const [id] = add(session());
		add(session({ startTime: '12:00', endTime: '13:00' }));
		expect(() => correct(id, session({ endTime: '12:30' }))).toThrow(/overlaps/);
		correct(id, session({ kind: 'activity', endTime: '12:00' }));
		expect(getEntry(w.db, id)!.kind).toBe('session');
		expect(() => correctEntry(w.db, id, 1, session(), 'x', () => w.pack, context)).toThrow(/changed since/);
	});

	it('reads the times in the zone the record was made in', () => {
		const [id] = add(session());
		correctEntry(w.db, id, 1, session({ endTime: '10:00' }), 'x', () => w.pack, { ...context, timeZone: 'UTC' });
		expect(getEntry(w.db, id)!.startsAt).toBe('2026-12-01T14:00:00.000Z');
	});

	it('removes a mistake from the totals but not from the history', () => {
		const [id] = add(session());
		verify(id);
		expect(() => removeEntry(w.db, id, 2, '', context)).toThrow(/reason/);
		removeEntry(w.db, id, 2, 'Logged for the wrong person', context);
		expect(logFacts(w.db, alex.id)).toEqual([]);
		expect(entryHistory(w.db, id)).toHaveLength(3);
		expect(() => correct(id, session({ endTime: '10:00' }))).toThrow(/removed/);
		expect(() => verify(id)).toThrow(/removed/);
	});
});

describe('dives and activities', () => {
	const dive = (over: Partial<LogInput> = {}) =>
		logInput({ kind: 'activity', phase: 'dmc', title: 'Wreck', site: 'Lake', environment: 'Cold, 5 m visibility', activities: ['training_dive', 'guided_dive'], startTime: '09:10', minutes: '35', depth: '18', depthUnit: 'm', participation: 'leading', ...pat, ...over });

	it('supports several requirements with one dive, without adding hours', () => {
		add(session());
		const [id] = add(dive());
		verify(id);
		expect(getEntry(w.db, id)).toMatchObject({ minutes: 35, endTime: '09:45', activities: ['training_dive', 'guided_dive'], depth: 18 });
		expect(requirement(alex, 'dmc.training_dives').detail).toBe('1 of 10');
		expect(requirement(alex, 'dmc.guided_dives').detail).toBe('1 of 4');
		expect(requirement(alex, 'dmc.hours.total').detail).toBe('0 h of 40 h · 2 h waiting to be verified');
	});

	it('refuses the same dive twice', () => {
		add(dive());
		expect(() => add(dive({ title: 'Again', startTime: '09:20' }))).toThrow(/counts only once/);
		expect(() => add(dive({ startTime: '' }))).toThrow(/a different dive/);
		add(dive({ startTime: '', separate: true }));
	});

	it.each([
		[{ activities: [] }, /at least one/],
		[{ activities: ['napping'] }, /at least one/],
		[{ title: '' }, /topic/],
		[{ site: '' }, /site/],
		[{ startTime: '', minutes: '' }, /how long/],
		[{ depth: '' }, /depth of the dive/],
		[{ depth: '0' }, /as a number/],
		[{ depth: 'deep' }, /as a number/],
		[{ depthUnit: '' }, /metres or feet/],
		[{ environment: '' }, /environment/],
		[{ activities: ['leadership'] }, /planning, control/],
		[{ professional: '' }, /name of the instructor/]
	] as [Partial<LogInput>, RegExp][])('refuses %o', (over, message) => {
		expect(() => add(dive(over))).toThrow(message);
	});

	it('records a briefing without a depth or length', () => {
		const [id] = add(dive({ activities: ['briefing'], startTime: '', minutes: '', depth: '', environment: '' }));
		expect(getEntry(w.db, id)).toMatchObject({ minutes: null, depth: null, depthUnit: '' });
	});
});

describe('evaluations', () => {
	const evaluation = (over: Partial<LogInput> = {}) =>
		logInput({ kind: 'evaluation', phase: 'idc', lesson: 'academic', subject: 'physics', title: 'Buoyancy', result: 'passed', score: '4.5', ...pat, ...over });
	let sam: Enrollment;
	beforeEach(() => {
		sam = enroll(w.db, w.pack, 'idc', 'Sam Candidate');
	});

	it('records the result, score and remediation, and never adds hours', () => {
		const [id] = add(evaluation({ minutes: '20', result: 'more_work', remediation: 'Repeat the summary' }), sam);
		verify(id);
		expect(getEntry(w.db, id)).toMatchObject({ result: 'more_work', score: '4.5', remediation: 'Repeat the summary', minutes: 20, category: '' });
		expect(requirement(sam, 'idc.eval.physics').detail).toBe('0 of 1 · 1 recorded but not qualifying');
		expect(requirement(sam, 'idc.hours.total').detail).toBe('0 h of 100 h');
	});

	it('refuses the same evaluation twice unless it is confirmed as another one', () => {
		add(evaluation(), sam);
		expect(() => add(evaluation({ title: 'buoyancy' }), sam)).toThrow(/another evaluation/);
		add(evaluation({ separate: true }), sam);
		add(evaluation({ title: 'Pressure' }), sam);
	});

	it.each([
		[{ lesson: '' }, /what was evaluated/],
		[{ title: '' }, /topic/],
		[{ subject: '' }, /subject/],
		[{ result: '' }, /result/],
		[{ professionalMember: '' }, /evaluator/]
	] as [Partial<LogInput>, RegExp][])('refuses %o', (over, message) => {
		expect(() => add(evaluation(over), sam)).toThrow(message);
	});

	it('drops a subject from water lessons and "full lesson" from presentations', () => {
		const [a] = add(evaluation({ lesson: 'open', fullLesson: true }), sam);
		expect(getEntry(w.db, a)).toMatchObject({ subject: '', fullLesson: true });
		const [b] = add(evaluation({ fullLesson: true }), sam);
		expect(getEntry(w.db, b)!.fullLesson).toBe(false);
	});

	it('refuses the IDC trainer as the IEC evaluator, whichever is recorded first', () => {
		const hours = (over: Partial<LogInput>) => session({ phase: 'idc', direct: true, ...pat, ...over });
		add(hours({}), sam);
		expect(() => add(evaluation({ phase: 'iec', professionalMember: '12345' }), sam)).toThrow(/different instructor trainer/);
		add(evaluation({ phase: 'iec', ...jordan }), sam);
		expect(() => add(hours({ onDate: '2026-12-03', ...jordan }), sam)).toThrow(/different instructor trainer/);
		add(evaluation({ phase: 'iec', title: 'Lesson', ...jordan, professionalMember: 'ABC 12345' }), sam);
	});

	it('knows who conducted an IDC elsewhere', () => {
		const kim = enroll(w.db, w.pack, 'iec', 'Kim');
		recordVerification(
			w.db,
			w.pack,
			kim.id,
			{ requirementId: 'iec.idc_completion', state: 'verified', method: 'external_record', conductedBy: 'Jordan Smith', conductedByMember: 'SDI 777', verifiedOn: '2026-12-01', valueNumber: null, valueDate: '2026-11-01', expiresOn: null, notes: '', reason: '', documentIds: [photo(kim)] },
			actor,
			context.now,
			'2026-12-29'
		);
		expect(() => add(evaluation({ phase: 'iec', ...jordan }), kim)).toThrow(/Jordan Smith/);
		add(evaluation({ phase: 'iec' }), kim);
	});
});

describe('hours from a paper record', () => {
	const paper = (over: Partial<LogInput> = {}) =>
		logInput({ kind: 'external_total', phase: 'idc', category: 'academic', coversFrom: '2026-09-01', onDate: '2026-10-31', hours: '30.5', directHours: '25', ...jordan, ...over });
	let kim: Enrollment;
	beforeEach(() => {
		kim = enroll(w.db, w.pack, 'iec', 'Kim Incoming');
	});

	it('counts once verified against the paper, which must be attached', () => {
		const [id] = add(paper(), kim);
		expect(whenText(getEntry(w.db, id)!)).toBe('2026-09-01 to 2026-10-31');
		expect(() => verify(id)).toThrow(/paper record/);
		expect(() => verify(id, { method: 'reviewed_original' })).toThrow(/Attach/);
		verify(id, { method: 'reviewed_original', documentIds: [photo(kim)] });
		expect(requirement(kim, 'iec.supervised_hours').detail).toBe('25 h of 40 h');
		expect(requirement(kim, 'idc.hours.total').detail).toBe('30.5 h of 100 h');
	});

	it('cannot be counted together with the sessions it is made of', () => {
		add(session({ phase: 'idc', category: 'academic', onDate: '2026-10-31' }), kim);
		expect(() => add(paper(), kim)).toThrow(/paper total and its sessions/);
		add(paper({ category: 'open' }), kim);
		expect(() => add(session({ phase: 'idc', category: 'open', onDate: '2026-09-01' }), kim)).toThrow(/paper total/);
		add(session({ phase: 'idc', category: 'open', onDate: '2026-11-01' }), kim);
		add(session({ phase: 'iec', category: 'open', onDate: '2026-09-01' }), kim);
		expect(() => add(paper({ category: 'open', coversFrom: '2026-10-31', onDate: '2026-11-30' }), kim)).toThrow(/paper total/);
	});

	it.each([
		[{ hours: '' }, /Enter the hours/],
		[{ hours: '0' }, /more than 0/],
		[{ directHours: '31' }, /more than the total/],
		[{ directHours: 'x' }, /directly supervised/],
		[{ category: 'excluded' }, /category/],
		[{ coversFrom: '' }, /first date/],
		[{ coversFrom: '2026-11-01' }, /after the last/],
		[{ professional: '' }, /gave the hours/]
	] as [Partial<LogInput>, RegExp][])('refuses %o', (over, message) => {
		expect(() => add(paper(over), kim)).toThrow(message);
	});

	it('is for one person at a time', () => {
		expect(() => add(paper(), kim, enroll(w.db, w.pack, 'iec', 'Lee'))).toThrow(/one person/);
	});
});

describe('prior credit', () => {
	const credit = (over: Partial<LogInput> = {}) => logInput({ kind: 'credit', title: 'SDI Divemaster 2025', hours: '40', ...jordan, ...over });
	let sam: Enrollment;
	beforeEach(() => {
		sam = enroll(w.db, w.pack, 'idc', 'Sam');
	});

	it('takes its limit from the pack', () => {
		expect(creditLimit(w.pack, 'idc')).toBe(2400);
		expect(creditLimit(w.pack, 'dmc')).toBeNull();
		expect(() => add(credit({ hours: '40.01' }), sam)).toThrow(/At most 40 h/);
		add(credit(), sam);
		expect(() => add(credit({ hours: '1' }), sam)).toThrow(/40 h is already recorded/);
	});

	it('refuses more than the limit, none at all, or credit without an approver', () => {
		expect(() => add(credit({ hours: '41' }), sam)).toThrow(/At most 40 h/);
		expect(() => add(credit({ hours: '0' }), sam)).toThrow(/nothing to record/);
		expect(() => add(credit({ title: '' }), sam)).toThrow(/earlier course/);
		expect(() => add(credit({ professional: '' }), sam)).toThrow(/approved the credit/);
		expect(() => add(credit({ professionalRole: 'instructor' }), sam)).toThrow(/Instructor Trainer or Course Director/);
		expect(() => addEntries(w.db, [sam.id], [credit()], () => undefined, context)).toThrow(/does not say/);
	});

	it('counts only once verified, towards the total and never as direct hours', () => {
		const [id] = add(credit({ hours: '12.5' }), sam);
		expect(requirement(sam, 'idc.hours.total').detail).toBe('0 h of 100 h · 12.5 h waiting to be verified');
		verify(id, { method: 'paper_signoff', documentIds: [photo(sam)] });
		expect(requirement(sam, 'idc.hours.total').detail).toBe('12.5 h of 100 h · includes 12.5 h prior credit');
		expect(requirement(sam, 'idc.hours.combined_direct').detail).toBe('0 h of 50 h');
		correct(id, credit({ hours: '20' }));
		expect(getEntry(w.db, id)!.minutes).toBe(1200);
	});
});

it('lists by course, state and kind, newest first', () => {
	const [a] = add(session());
	const [b] = add(session({ onDate: '2026-12-02' }));
	verify(a);
	expect(listEntries(w.db).map((e) => e.entryId)).toEqual([b, a]);
	expect(listEntries(w.db, { state: 'pending' }).map((e) => e.entryId)).toEqual([b]);
	expect(listEntries(w.db, { enrollmentId: alex.id, kind: 'activity' })).toEqual([]);
});

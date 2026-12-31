import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getEnrollment, type Enrollment } from '../courses/enrollments.ts';
import { METHODS, latestVerifications, type Actor, type Method } from '../courses/verifications.ts';
import { citedDocuments } from '../documents/store.ts';
import { isIsoDate } from '../standards/dates.ts';
import { requirementsFor, type Pack, type Track } from '../standards/pack.ts';
import {
	ACTIVITIES,
	CATEGORIES,
	DEPTH_UNITS,
	LESSONS,
	PHASES,
	ROLES,
	SUBJECTS,
	hoursText,
	parseHours,
	type Activity,
	type Category,
	type DepthUnit,
	type Lesson,
	type LogFact,
	type LogKind,
	type Phase,
	type ProfessionalRole,
	type Subject
} from '../standards/training.ts';
import { interval, isTime, moments, nextDate, zoned } from './time.ts';

export const KINDS: Record<LogKind, string> = {
	session: 'Hours',
	activity: 'Dive or activity',
	evaluation: 'Evaluation',
	external_total: 'Hours from a paper record',
	credit: 'Prior credit'
};

export const KINDS_FOR: Record<Track, LogKind[]> = {
	dmc: ['session', 'activity', 'external_total'],
	idc: ['session', 'evaluation', 'external_total', 'credit'],
	iec: ['session', 'evaluation', 'external_total', 'credit']
};

export const PHASES_FOR: Record<Track, Phase[]> = { dmc: ['dmc'], idc: ['idc', 'iec'], iec: ['idc', 'iec'] };

export const STATES = { pending: 'Waiting to be verified', verified: 'Verified', void: 'Removed' } as const;
export type LogState = keyof typeof STATES;

/** What the person did: watching, helping and leading are different things. */
export const PARTICIPATION = { student: 'Taking part as a student', observing: 'Observing', assisting: 'Assisting', leading: 'Leading' } as const;
export type Participation = keyof typeof PARTICIPATION;

export const RESULTS = { passed: 'Passed', more_work: 'More work needed' } as const;
export type Result = keyof typeof RESULTS;

export const LOG_METHODS = { observed: 'I supervised or watched it myself', ...METHODS } as const;
export type LogMethod = 'observed' | Method;

/** A problem with the input the user can fix; its message is safe to show. */
export class LogError extends Error {}
const fail = (message: string): never => {
	throw new LogError(message);
};

/** A record as typed into the form. Anything a kind of record does not use is ignored. */
export interface LogInput {
	kind: string;
	phase: string;
	category: string;
	onDate: string;
	coversFrom: string;
	startTime: string;
	endTime: string;
	nextDay: boolean;
	minutes: string;
	hours: string;
	directHours: string;
	direct: boolean;
	separate: boolean;
	title: string;
	site: string;
	environment: string;
	participation: string;
	activities: string[];
	depth: string;
	depthUnit: string;
	lesson: string;
	subject: string;
	fullLesson: boolean;
	result: string;
	score: string;
	remediation: string;
	professional: string;
	professionalMember: string;
	professionalRole: string;
	notes: string;
}

/** What a record says happened. Changing any of it after verification needs a new verification. */
export interface Facts {
	kind: LogKind;
	phase: Phase;
	category: Category | '';
	onDate: string;
	coversFrom: string | null;
	startTime: string | null;
	endTime: string | null;
	nextDay: boolean;
	timeZone: string;
	startsAt: string | null;
	endsAt: string | null;
	minutes: number | null;
	directMinutes: number;
	separate: boolean;
	title: string;
	site: string;
	environment: string;
	participation: Participation | '';
	activities: Activity[];
	depth: number | null;
	depthUnit: DepthUnit | '';
	lesson: Lesson | '';
	subject: Subject | '';
	fullLesson: boolean;
	result: Result | '';
	score: string;
	remediation: string;
	professional: string;
	professionalMember: string;
	professionalRole: ProfessionalRole | '';
	notes: string;
}

export interface LogEntry extends Facts {
	/** This revision; `entryId` stays the same through every correction. */
	id: string;
	entryId: string;
	revision: number;
	groupId: string;
	enrollmentId: string;
	personId: string;
	fullName: string;
	track: Track;
	state: LogState;
	verifier: string;
	verifierMember: string;
	method: LogMethod | '';
	verifiedOn: string | null;
	reason: string;
	recordedAt: string;
	recordedBy: string;
}

/** Who is recording, when and where. */
export interface LogContext {
	actor: Actor;
	now: Date;
	timeZone: string;
}

const LIMITS: Partial<Record<keyof LogInput, number>> = {
	title: 200,
	site: 200,
	environment: 200,
	score: 60,
	remediation: 1000,
	professional: 120,
	professionalMember: 40,
	notes: 1000
};

const has = <T extends string>(set: Record<T, string>, value: string): value is T => Object.hasOwn(set, value);

function wholeMinutes(value: string): number | null {
	if (value === '') return null;
	if (!/^\d{1,4}$/.test(value) || Number(value) < 1) fail('Enter the minutes as a whole number from 1.');
	return Number(value);
}

function hoursInput(value: string, what: string): number {
	const minutes = parseHours(value);
	return minutes === undefined ? fail(`Enter the ${what} as a number with up to two decimals, such as 12.5.`) : minutes;
}

function clockTimes(input: LogInput, onDate: string, now: Date, timeZone: string) {
	const minutes = wholeMinutes(input.minutes);
	const none = { startTime: null, endTime: null, nextDay: false, startsAt: null, endsAt: null, minutes };
	const { startTime, endTime } = input;
	if (startTime === '' && endTime === '') return none;
	if (!isTime(startTime)) return fail('Enter the start time, or leave both times blank and enter the minutes.');
	const skipped = (time: string) => fail(`The clocks went forward past ${time} that day, so that time did not happen. Check the times.`);
	let span: { startsAt: number; endsAt: number; minutes: number };
	if (endTime === '') {
		if (minutes === null) return fail('Enter the end time or the minutes.');
		if (minutes > 1440) return fail('One record can cover at most 24 hours.');
		const [start] = moments(onDate, startTime, timeZone);
		if (start === undefined) return skipped(startTime);
		span = { startsAt: start, endsAt: start + minutes * 60_000, minutes };
	} else {
		if (!isTime(endTime)) return fail('Enter the end time.');
		const found = interval(onDate, startTime, endTime, input.nextDay, minutes, timeZone);
		if ('problem' in found) {
			switch (found.problem) {
				case 'skipped':
					return skipped(found.time);
				case 'order':
					return fail('The end time must be after the start time. If it ran past midnight, tick "Ends the next day".');
				case 'ambiguous':
					return fail(`The clocks went back during this time, so it lasted ${found.minutes.join(' or ')} minutes. Enter the minutes as well.`);
				case 'mismatch':
					return fail(`Those times are ${found.minutes} minutes apart, not ${minutes}. Correct one of them.`);
			}
		}
		span = found;
	}
	if (span.minutes > 1440) return fail('One record can cover at most 24 hours.');
	if (span.endsAt > now.getTime()) return fail('The end time cannot be in the future.');
	const end = zoned(span.endsAt, timeZone);
	return {
		startTime,
		endTime: end.time,
		nextDay: end.date !== onDate,
		startsAt: new Date(span.startsAt).toISOString(),
		endsAt: new Date(span.endsAt).toISOString(),
		minutes: span.minutes
	};
}

/** Checks what was typed and returns only the facts this kind of record uses. */
function readFacts(input: LogInput, track: Track, now: Date, timeZone: string): Facts {
	if (!has(KINDS, input.kind) || !KINDS_FOR[track].includes(input.kind)) return fail('That kind of record does not apply to this course.');
	const kind = input.kind;
	for (const [key, max] of Object.entries(LIMITS)) {
		if ((input[key as keyof LogInput] as string).length > max) fail(`One of the fields is too long: the limit is ${max} characters.`);
	}
	const today = zoned(now.getTime(), timeZone).date;
	const onDate = input.onDate;
	if (!isIsoDate(onDate)) fail('Enter the date.');
	if (onDate > today) fail('The date cannot be in the future.');
	const phase = kind === 'credit' ? 'idc' : input.phase;
	if (!has(PHASES, phase) || !PHASES_FOR[track].includes(phase)) return fail('Choose the phase.');

	const facts: Facts = {
		kind,
		phase,
		category: '',
		onDate,
		coversFrom: null,
		startTime: null,
		endTime: null,
		nextDay: false,
		timeZone,
		startsAt: null,
		endsAt: null,
		minutes: null,
		directMinutes: 0,
		separate: false,
		title: input.title.trim(),
		site: '',
		environment: '',
		participation: '',
		activities: [],
		depth: null,
		depthUnit: '',
		lesson: '',
		subject: '',
		fullLesson: false,
		result: '',
		score: '',
		remediation: '',
		professional: input.professional.trim(),
		professionalMember: input.professionalMember.trim(),
		professionalRole: has(ROLES, input.professionalRole) ? input.professionalRole : '',
		notes: input.notes.trim()
	};
	const requireProfessional = (who: string) => {
		if (!facts.professional) fail(`Enter the name of ${who}.`);
		if (!facts.professionalMember) fail(`Enter the member number of ${who}.`);
		if (!facts.professionalRole) fail(`Choose the role of ${who}.`);
	};
	const participation = (): Participation => (has(PARTICIPATION, input.participation) ? input.participation : fail('Choose how the person took part.'));

	if (kind === 'session') {
		if (!has(CATEGORIES, input.category)) return fail('Choose the category.');
		if (!facts.title) fail('Enter the activity, topic or class.');
		const times = clockTimes(input, onDate, now, timeZone);
		if (times.minutes === null) return fail('Enter the start and end times, or the minutes.');
		if (times.minutes > 1440) fail('One record can cover at most 24 hours.');
		if (input.direct) requireProfessional('the supervising professional');
		return {
			...facts,
			...times,
			category: input.category,
			directMinutes: input.direct ? times.minutes : 0,
			separate: input.separate,
			site: input.site.trim(),
			participation: participation()
		};
	}

	if (kind === 'activity') {
		const activities = (Object.keys(ACTIVITIES) as Activity[]).filter((a) => input.activities.includes(a));
		if (activities.length === 0) fail('Choose at least one thing this shows.');
		if (!facts.title) fail('Enter the activity, topic or class.');
		const site = input.site.trim() || fail('Enter the site.');
		const times = clockTimes(input, onDate, now, timeZone);
		const environment = input.environment.trim();
		const dive = activities.includes('training_dive') || activities.includes('guided_dive');
		let depth: number | null = null;
		if (input.depth !== '') {
			depth = Number(input.depth);
			if (!/^\d{1,3}(\.\d{1,2})?$/.test(input.depth) || depth <= 0) fail('Enter the depth as a number.');
			if (!has(DEPTH_UNITS, input.depthUnit)) fail('Choose metres or feet.');
		}
		if (dive) {
			if (times.minutes === null) fail('Enter how long the dive lasted.');
			if (depth === null) fail('Enter the depth of the dive.');
			if (!environment) fail('Describe the environment and conditions of the dive.');
		}
		if (activities.includes('leadership') && !facts.notes) fail('Describe in the notes the planning, control and problem solving shown.');
		requireProfessional('the instructor');
		return {
			...facts,
			...times,
			activities,
			site,
			environment,
			depth,
			depthUnit: depth === null ? '' : (input.depthUnit as DepthUnit),
			separate: input.separate,
			participation: participation()
		};
	}

	if (kind === 'evaluation') {
		if (!has(LESSONS, input.lesson)) return fail('Choose what was evaluated.');
		if (!facts.title) fail('Enter the topic.');
		const subject = input.lesson === 'academic' ? input.subject : '';
		if (input.lesson === 'academic' && !has(SUBJECTS, subject)) return fail('Choose the subject of the academic presentation.');
		if (!has(RESULTS, input.result)) return fail('Choose the result.');
		requireProfessional('the evaluator');
		return {
			...facts,
			minutes: wholeMinutes(input.minutes),
			lesson: input.lesson,
			subject: subject as Subject | '',
			fullLesson: input.lesson !== 'academic' && input.fullLesson,
			result: input.result,
			score: input.score.trim(),
			remediation: input.remediation.trim(),
			separate: input.separate
		};
	}

	const minutes = hoursInput(input.hours, 'hours');
	if (minutes === 0) fail(kind === 'credit' ? 'Enter the approved hours. With no credit there is nothing to record.' : 'Enter more than 0 hours.');
	if (kind === 'credit') {
		if (!facts.title) fail('Enter the earlier course the credit comes from.');
		requireProfessional('the trainer who approved the credit');
		if (facts.professionalRole === 'instructor') fail('Prior credit is approved by an Instructor Trainer or Course Director.');
		return { ...facts, minutes };
	}
	if (!has(CATEGORIES, input.category) || input.category === 'excluded') return fail('Choose the category.');
	if (!isIsoDate(input.coversFrom)) fail('Enter the first date the paper record covers.');
	if (input.coversFrom > onDate) fail('The first date must not be after the last date.');
	const directMinutes = hoursInput(input.directHours === '' ? '0' : input.directHours, 'directly supervised hours');
	if (directMinutes > minutes) fail('The directly supervised hours cannot be more than the total.');
	requireProfessional('the trainer who gave the hours');
	return { ...facts, title: facts.title || 'Hours from a paper record', category: input.category, coversFrom: input.coversFrom, minutes, directMinutes };
}

const FACT_COLUMNS = [
	'kind',
	'phase',
	'category',
	'on_date',
	'covers_from',
	'start_time',
	'end_time',
	'next_day',
	'time_zone',
	'starts_at',
	'ends_at',
	'minutes',
	'direct_minutes',
	'separate',
	'title',
	'site',
	'environment',
	'participation',
	'activities',
	'depth',
	'depth_unit',
	'lesson',
	'subject',
	'full_lesson',
	'result',
	'score',
	'remediation',
	'professional',
	'professional_member',
	'professional_role',
	'notes'
] as const;

type Value = string | number | null;
const camel = (column: string) => column.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
const stored = (value: unknown): Value => (typeof value === 'boolean' ? Number(value) : Array.isArray(value) ? value.join(' ') : (value as Value));
const factValues = (f: Facts): Value[] => FACT_COLUMNS.map((c) => stored(f[camel(c) as keyof Facts]));

const SELECT = `SELECT t.*, e.person_id, p.full_name, e.track FROM training_log t
	JOIN enrollments e ON e.id = t.enrollment_id JOIN people p ON p.id = e.person_id`;
const CURRENT = 't.revision = (SELECT MAX(revision) FROM training_log n WHERE n.entry_id = t.entry_id)';

function toEntry(row: Record<string, Value>): LogEntry {
	const entry = Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v])) as unknown as LogEntry;
	return {
		...entry,
		nextDay: row.next_day === 1,
		separate: row.separate === 1,
		fullLesson: row.full_lesson === 1,
		activities: String(row.activities).split(' ').filter(Boolean) as Activity[]
	};
}

const query = (db: DatabaseSync, where: string, ...args: string[]) =>
	(db.prepare(`${SELECT} WHERE ${where}`).all(...args) as Record<string, Value>[]).map(toEntry);

/** The record as it stands now. */
export const getEntry = (db: DatabaseSync, entryId: string): LogEntry | undefined => query(db, `${CURRENT} AND t.entry_id = ?`, entryId)[0];

/** Every revision, newest first. */
export const entryHistory = (db: DatabaseSync, entryId: string): LogEntry[] => query(db, 't.entry_id = ? ORDER BY t.revision DESC', entryId);

export function listEntries(db: DatabaseSync, filter: { enrollmentId?: string; state?: string; kind?: string } = {}): LogEntry[] {
	const where = [CURRENT];
	const args: string[] = [];
	const add = (sql: string, value?: string) => {
		if (!value) return;
		where.push(sql);
		args.push(value);
	};
	add('t.enrollment_id = ?', filter.enrollmentId);
	add('t.state = ?', filter.state);
	add('t.kind = ?', filter.kind);
	return query(db, `${where.join(' AND ')} ORDER BY t.on_date DESC, coalesce(t.starts_at, '') DESC, lower(p.full_name), t.entry_id`, ...args);
}

/** A course's current records, as far as measuring requirements needs them. */
export const logFacts = (db: DatabaseSync, enrollmentId: string): LogFact[] =>
	listEntries(db, { enrollmentId })
		.filter((e) => e.state !== 'void')
		.map((e) => ({
			kind: e.kind,
			verified: e.state === 'verified',
			phase: e.phase,
			category: e.category,
			minutes: e.minutes,
			directMinutes: e.directMinutes,
			professionalRole: e.professionalRole,
			activities: e.activities,
			depth: e.depth,
			depthUnit: e.depthUnit,
			lesson: e.lesson,
			subject: e.subject,
			fullLesson: e.fullLesson,
			passed: e.result === 'passed'
		}));

/** When a record happened, in words. */
export function whenText(e: Pick<Facts, 'onDate' | 'coversFrom' | 'startTime' | 'endTime' | 'nextDay'>): string {
	if (e.coversFrom) return `${e.coversFrom} to ${e.onDate}`;
	return e.startTime ? `${e.onDate}, ${e.startTime} to ${e.endTime}${e.nextDay ? ' the next day' : ''}` : e.onDate;
}

const datesOf = (f: Facts) => (f.nextDay ? [f.onDate, nextDate(f.onDate)] : [f.onDate]);

/** The same member number, however it is typed: "SDI 777" and "777" match, "ABC 777" and "SDI 777" do not. */
export function sameMember(a: string, b: string): boolean {
	const split = (v: string) => ({ digits: v.replace(/\D/g, ''), letters: v.replace(/[^a-z]/gi, '').toLowerCase() });
	const x = split(a);
	const y = split(b);
	return x.digits === y.digits && (x.letters === y.letters || (x.digits !== '' && (!x.letters || !y.letters)));
}

/** The IEC is evaluated by someone who did not conduct the person's IDC. */
function checkIndependence(db: DatabaseSync, who: Enrollment, facts: Facts, others: LogEntry[]) {
	const conductsIdc = (f: Facts) => f.phase === 'idc' && (f.kind === 'evaluation' || f.directMinutes > 0);
	const evaluatesIec = (f: Facts) => f.phase === 'iec' && f.kind === 'evaluation';
	const same = (f: Facts) => sameMember(f.professionalMember, facts.professionalMember);
	const refuse = () =>
		fail(`${facts.professional} is recorded for both the IDC and the IEC evaluation of ${who.fullName}. The IEC must be evaluated by a different instructor trainer.`);
	if (evaluatesIec(facts)) {
		if (others.some((o) => conductsIdc(o) && same(o))) refuse();
		const idc = latestVerifications(db, who.id).get('iec.idc_completion');
		if (idc?.state === 'verified' && sameMember(idc.conductedByMember, facts.professionalMember)) refuse();
	}
	if (conductsIdc(facts) && others.some((o) => evaluatesIec(o) && same(o))) refuse();
}

/** Refuses anything that would count the same time, dive or evaluation twice, in any of the person's courses. */
function checkConflicts(db: DatabaseSync, who: Enrollment, facts: Facts, exceptEntry: string) {
	const others = query(db, `${CURRENT} AND t.state <> 'void' AND e.person_id = ? AND t.entry_id <> ?`, who.personId, exceptEntry);
	checkIndependence(db, who, facts, others);
	const same = others.filter((o) => o.kind === facts.kind);
	const confirmSeparate = (other: LogEntry, what: string) => {
		if (!facts.separate) fail(`${who.fullName} already has "${other.title}" on ${whenText(other)}. If this is ${what}, tick "Separate from anything else recorded that day".`);
	};

	if (facts.kind === 'session' || facts.kind === 'activity') {
		const session = facts.kind === 'session';
		for (const o of same) {
			if (facts.startsAt && o.startsAt) {
				if (facts.startsAt < o.endsAt! && o.startsAt < facts.endsAt!) {
					fail(
						`This overlaps "${o.title}" for ${who.fullName} (${whenText(o)}). ` +
							(session
								? 'Time counts only once: change the times, or split the session where the category, phase or supervision changes.'
								: 'A dive or activity counts only once: put everything it shows on one record.')
					);
				}
			} else if (datesOf(o).some((d) => datesOf(facts).includes(d))) confirmSeparate(o, session ? 'different time' : 'a different dive or activity');
		}
		if (session) {
			const day = same.filter((o) => o.onDate === facts.onDate).reduce((n, o) => n + o.minutes!, facts.minutes!);
			if (day > 1440) fail(`${who.fullName} would have more than 24 hours on ${facts.onDate}.`);
		}
	}

	if (facts.kind === 'evaluation') {
		const twin = same.find(
			(o) => o.onDate === facts.onDate && o.phase === facts.phase && o.lesson === facts.lesson && o.title.toLowerCase() === facts.title.toLowerCase()
		);
		if (twin) confirmSeparate(twin, 'another evaluation');
	}

	if (facts.kind === 'session' || facts.kind === 'external_total') {
		const from = (f: Facts) => f.coversFrom ?? f.onDate;
		const clash = others.find(
			(o) =>
				(o.kind === 'external_total' || (o.kind === 'session' && facts.kind === 'external_total')) &&
				o.phase === facts.phase &&
				o.category === facts.category &&
				from(o) <= facts.onDate &&
				from(facts) <= o.onDate
		);
		if (clash) {
			fail(
				`${who.fullName} already has ${PHASES[facts.phase]} ${CATEGORIES[facts.category as Category].toLowerCase()} hours for ${whenText(clash)} ("${clash.title}"). ` +
					'Time cannot be counted from both a paper total and its sessions: change the dates or remove one of them.'
			);
		}
	}
}

/** The most prior credit a pack lets count, in minutes, or null when it allows none. */
export function creditLimit(pack: Pack, track: Track): number | null {
	const limits = requirementsFor(pack, track).flatMap((r) => (r.rule.kind === 'log_hours' && r.rule.maxCreditHours !== undefined ? [r.rule.maxCreditHours] : []));
	return limits.length ? Math.round(Math.min(...limits) * 60) : null;
}

function checkCredit(db: DatabaseSync, who: Enrollment, facts: Facts, pack: Pack | undefined, exceptEntry: string) {
	const limit = pack ? creditLimit(pack, who.track) : null;
	if (limit === null) return fail("This course's standards pack does not say how much prior credit may count, so credit cannot be recorded.");
	const already = listEntries(db, { enrollmentId: who.id, kind: 'credit' })
		.filter((e) => e.state !== 'void' && e.entryId !== exceptEntry)
		.reduce((n, e) => n + e.minutes!, 0);
	if (already + facts.minutes! > limit) fail(`At most ${hoursText(limit)} of prior credit can count${already ? `, and ${hoursText(already)} is already recorded` : ''}.`);
}

function insert(
	db: DatabaseSync,
	row: { entryId: string; revision: number; groupId: string; enrollmentId: string; state: LogState; reason: string },
	facts: Facts,
	signed: { verifier: string; verifierMember: string; method: LogMethod | ''; verifiedOn: string | null },
	documentIds: string[],
	context: LogContext
) {
	const id = randomUUID();
	const columns = ['id', 'entry_id', 'revision', 'group_id', 'enrollment_id', 'state', 'reason', ...FACT_COLUMNS, 'verifier', 'verifier_member', 'method', 'verified_on', 'recorded_at', 'recorded_by'];
	db.prepare(`INSERT INTO training_log (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`).run(
		id,
		row.entryId,
		row.revision,
		row.groupId,
		row.enrollmentId,
		row.state,
		row.reason,
		...factValues(facts),
		signed.verifier,
		signed.verifierMember,
		signed.method,
		signed.verifiedOn,
		context.now.toISOString(),
		context.actor.user
	);
	const link = db.prepare('INSERT INTO training_log_evidence (log_id, document_id) VALUES (?, ?)');
	for (const doc of documentIds) link.run(id, doc);
}

/** Checks and writes together, so two requests cannot both pass a check that only one of them should. */
function transaction<T>(db: DatabaseSync, work: () => T): T {
	db.exec('BEGIN IMMEDIATE');
	try {
		const result = work();
		db.exec('COMMIT');
		return result;
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
}

const UNSIGNED = { verifier: '', verifierMember: '', method: '' as const, verifiedOn: null };

/**
 * Adds one record per person for each input, all waiting to be verified one by one. Nothing is saved unless
 * every record is valid for every person.
 */
export function addEntries(
	db: DatabaseSync,
	enrollmentIds: string[],
	inputs: LogInput[],
	packFor: (enrollmentId: string) => Pack | undefined,
	context: LogContext
): string[] {
	const people = [...new Set(enrollmentIds)];
	if (people.length === 0) fail('Choose at least one person.');
	if (inputs.length === 0) fail('Enter the hours for at least one category.');
	return transaction(db, () =>
		inputs.flatMap((input) => {
			const groupId = randomUUID();
			return people.map((enrollmentId) => {
				const who = getEnrollment(db, enrollmentId) ?? fail('Course not found.');
				if (who.status !== 'preparing' && who.status !== 'in_training') fail(`The course of ${who.fullName} is closed. Reopen it to add records.`);
				const facts = readFacts(input, who.track, context.now, context.timeZone);
				if (people.length > 1 && (facts.kind === 'credit' || facts.kind === 'external_total')) fail('Paper totals and prior credit are recorded for one person at a time.');
				checkConflicts(db, who, facts, '');
				if (facts.kind === 'credit') checkCredit(db, who, facts, packFor(who.id), '');
				const entryId = randomUUID();
				insert(db, { entryId, revision: 1, groupId, enrollmentId, state: 'pending', reason: '' }, facts, UNSIGNED, [], context);
				return entryId;
			});
		})
	);
}

/** The current record, provided it is still the one the user was looking at. */
function currentEntry(db: DatabaseSync, entryId: string, revision: number): LogEntry {
	const entry = getEntry(db, entryId) ?? fail('Record not found.');
	if (entry.state === 'void') fail('This record was removed.');
	if (entry.revision !== revision) fail('This record has changed since you opened it. Check it again.');
	return entry;
}

function reasonText(reason: string): string {
	const text = reason.trim() || fail('Give a reason for the change.');
	if (text.length > 500) fail('Reasons are limited to 500 characters.');
	return text;
}

/** Older notes may hold CRLF line breaks, which a form no longer sends. That alone is not a change. */
const evenBreaks = (text: string) => text.replaceAll('\r\n', '\n');

/** Appends corrected facts with the reason. The earlier values stay in the history, and the record must be verified again. */
export function correctEntry(
	db: DatabaseSync,
	entryId: string,
	revision: number,
	input: LogInput,
	reason: string,
	packFor: (enrollmentId: string) => Pack | undefined,
	context: LogContext
): void {
	const why = reasonText(reason);
	transaction(db, () => {
		const before = currentEntry(db, entryId, revision);
		const who = getEnrollment(db, before.enrollmentId)!;
		// The clock times were entered in the record's own time zone.
		const facts = readFacts({ ...input, kind: before.kind }, who.track, context.now, before.timeZone);
		if (JSON.stringify(factValues(facts)) === JSON.stringify(factValues({ ...before, notes: evenBreaks(before.notes) }))) fail('Nothing was changed.');
		checkConflicts(db, who, facts, entryId);
		if (facts.kind === 'credit') checkCredit(db, who, facts, packFor(who.id), entryId);
		insert(db, { ...before, revision: revision + 1, state: 'pending', reason: why }, facts, UNSIGNED, evidenceOf(db, before.id).map((d) => d.id), context);
	});
}

/** Takes a mistaken record out of every total. It stays in the history. */
export function removeEntry(db: DatabaseSync, entryId: string, revision: number, reason: string, context: LogContext): void {
	const why = reasonText(reason);
	transaction(db, () => {
		const before = currentEntry(db, entryId, revision);
		insert(db, { ...before, revision: revision + 1, state: 'void', reason: why }, before, UNSIGNED, evidenceOf(db, before.id).map((d) => d.id), context);
	});
}

export interface Signing {
	method: string;
	verifiedOn: string;
	documentIds: string[];
}

const fromPaper = (kind: LogKind) => kind === 'external_total' || kind === 'credit';

/** Everything about a verification that can be checked before its photos are stored. */
export function checkSigning(db: DatabaseSync, entryId: string, revision: number, input: Omit<Signing, 'documentIds'>, { actor, now, timeZone }: LogContext) {
	const verifier = actor.trainerName.trim() || fail('Add your name in Settings before verifying: you are recorded as the verifier.');
	const verifierMember = actor.trainerMember.trim();
	const entry = currentEntry(db, entryId, revision);
	if (entry.state === 'verified') fail('This record is already verified.');
	if (!has(LOG_METHODS, input.method)) return fail('Choose how it was verified.');
	if (!isIsoDate(input.verifiedOn)) fail('Enter the verification date.');
	if (input.verifiedOn > zoned(now.getTime(), timeZone).date) fail('The verification date cannot be in the future.');
	if (input.verifiedOn < entry.onDate) fail('The verification date cannot be before the record itself.');
	if (input.method === 'observed') {
		if (fromPaper(entry.kind)) fail('This comes from a paper record, so it cannot be verified as something you watched.');
		const you =
			entry.professionalMember && verifierMember
				? sameMember(entry.professionalMember, verifierMember)
				: entry.professional.toLowerCase() === verifier.toLowerCase();
		if (entry.professional && !you) fail(`${entry.professional} is recorded for this, not you. Verify it from their sign-off or record.`);
	}
	return { entry, signed: { verifier, verifierMember, method: input.method, verifiedOn: input.verifiedOn } };
}

/** Signs one record exactly as shown. The verifier is always the instructor named in Settings. */
export function verifyEntry(db: DatabaseSync, entryId: string, revision: number, input: Signing, context: LogContext): void {
	transaction(db, () => {
		const { entry, signed } = checkSigning(db, entryId, revision, input, context);
		const docs = [...new Set(input.documentIds)];
		const owns = db.prepare('SELECT 1 FROM documents WHERE id = ? AND person_id = ?');
		for (const id of docs) if (!owns.get(id, entry.personId)) fail('Evidence document not found for this person.');
		if (fromPaper(entry.kind) && docs.length === 0) fail('Attach the paper record as evidence: upload a photo or choose an existing document.');
		insert(db, { ...entry, revision: revision + 1, state: 'verified', reason: '' }, entry, signed, docs, context);
	});
}

/** The documents cited by one revision of a record. */
export const evidenceOf = (db: DatabaseSync, logId: string) =>
	citedDocuments(db, 'training_log_evidence', logId);

import type { DatabaseSync } from 'node:sqlite';
import { getSettings } from '../settings.ts';
import { ACTIVITIES, CATEGORIES, DEPTH_UNITS, LESSONS, PHASES, ROLES, SUBJECTS, hoursText, type HoursCell, type hoursTable } from '../standards/training.ts';
import { KINDS, LOG_METHODS, PARTICIPATION, RESULTS, STATES, evidenceOf, whenText, type Facts, type LogEntry, type LogInput } from './log.ts';
import { zoned } from './time.ts';

const lengthText = (minutes: number) => `${hoursText(minutes)} (${minutes} min)`;

/** A record's facts as labelled text, in reading order. Blank ones are left out. */
export function describeFacts(e: Facts): { label: string; value: string }[] {
	const timed = e.kind === 'activity' || e.kind === 'evaluation';
	const rows: [string, string][] = [
		['Phase', PHASES[e.phase]],
		[e.kind === 'credit' ? 'Approved on' : 'When', whenText(e)],
		['Category', e.category && CATEGORIES[e.category]],
		['Shows', e.activities.map((a) => ACTIVITIES[a]).join(', ')],
		['Evaluated', e.lesson && `${LESSONS[e.lesson]}${e.fullLesson ? ', full lesson' : ''}`],
		['Subject', e.subject && SUBJECTS[e.subject]],
		[{ session: 'Activity, topic or class', activity: 'Activity', evaluation: 'Topic', external_total: 'Paper record', credit: 'Earlier course' }[e.kind], e.title],
		[timed ? 'Length' : 'Time', e.minutes === null ? '' : lengthText(e.minutes)],
		['Directly supervised', e.kind === 'session' ? (e.directMinutes ? 'Yes' : 'No') : e.kind === 'external_total' ? lengthText(e.directMinutes) : ''],
		['Depth', e.depth === null || e.depthUnit === '' ? '' : `${e.depth} ${DEPTH_UNITS[e.depthUnit]}`],
		['Site', e.site],
		['Environment and conditions', e.environment],
		['Took part as', e.participation && PARTICIPATION[e.participation]],
		['Result', e.result && RESULTS[e.result]],
		['Score', e.score],
		['Remediation', e.remediation],
		[
			{ session: 'Supervising professional', activity: 'Instructor', evaluation: 'Evaluator', external_total: 'Hours given by', credit: 'Approved by' }[e.kind],
			e.professional && [e.professional, e.professionalMember && `(${e.professionalMember})`, e.professionalRole && ROLES[e.professionalRole]].filter(Boolean).join(' ')
		],
		['Confirmed as separate', e.separate ? 'Yes' : ''],
		['Notes', e.notes]
	];
	return rows.filter(([, value]) => value).map(([label, value]) => ({ label, value }));
}

/** What one revision changed: each fact before and after. */
export function changes(before: Facts, after: Facts): { label: string; from: string; to: string }[] {
	const from = new Map(describeFacts(before).map((r) => [r.label, r.value]));
	const to = new Map(describeFacts(after).map((r) => [r.label, r.value]));
	return [...new Set([...from.keys(), ...to.keys()])]
		.filter((label) => from.get(label) !== to.get(label))
		.map((label) => ({ label, from: from.get(label) ?? 'blank', to: to.get(label) ?? 'blank' }));
}

/** One line for lists. */
export function listItem(e: LogEntry) {
	const details = [
		PHASES[e.phase],
		e.category && CATEGORIES[e.category],
		e.lesson && LESSONS[e.lesson],
		...e.activities.map((a) => ACTIVITIES[a]),
		e.minutes === null ? '' : e.kind === 'session' || e.kind === 'external_total' || e.kind === 'credit' ? hoursText(e.minutes) : `${e.minutes} min`,
		e.directMinutes ? (e.kind === 'session' ? 'direct supervision' : `${hoursText(e.directMinutes)} direct`) : '',
		e.result && RESULTS[e.result]
	].filter(Boolean);
	return { id: e.entryId, name: e.fullName, title: e.title, when: whenText(e), kind: KINDS[e.kind], details: details.join(' · '), state: e.state, stateLabel: STATES[e.state] };
}

/** Every revision, newest first, with what it changed. */
export const historyView = (db: DatabaseSync, history: LogEntry[]) =>
	history.map((h, i) => {
		const before = history[i + 1];
		return {
			id: h.id,
			title: !before ? 'Recorded' : h.state === 'verified' ? 'Verified' : h.state === 'void' ? 'Removed' : 'Corrected',
			changes: before ? changes(before, h) : describeFacts(h).map((r) => ({ label: r.label, from: '', to: r.value })),
			verifier: h.verifier,
			verifierMember: h.verifierMember,
			verifiedOn: h.verifiedOn,
			method: h.method && LOG_METHODS[h.method],
			reason: h.reason,
			recordedAt: h.recordedAt,
			recordedBy: h.recordedBy,
			evidence: evidenceOf(db, h.id)
		};
	});

const choices = (set: Record<string, string>) => Object.entries(set).map(([value, label]) => ({ value, label }));

export const formChoices = {
	categories: choices(CATEGORIES),
	activities: choices(ACTIVITIES),
	lessons: choices(LESSONS),
	subjects: choices(SUBJECTS),
	roles: choices(ROLES),
	units: choices(DEPTH_UNITS),
	participation: choices(PARTICIPATION),
	results: choices(RESULTS)
};

export type FormValues = Partial<LogInput>;

const text = (data: FormData, key: string) => String(data.get(key) ?? '').trim();

/** The log form as typed. */
export const readForm = (data: FormData): LogInput => ({
	kind: text(data, 'kind'),
	phase: text(data, 'phase'),
	category: text(data, 'category'),
	onDate: text(data, 'onDate'),
	coversFrom: text(data, 'coversFrom'),
	startTime: text(data, 'startTime'),
	endTime: text(data, 'endTime'),
	nextDay: data.has('nextDay'),
	minutes: text(data, 'minutes'),
	hours: text(data, 'hours'),
	directHours: text(data, 'directHours'),
	direct: data.has('direct'),
	separate: data.has('separate'),
	title: text(data, 'title'),
	site: text(data, 'site'),
	environment: text(data, 'environment'),
	participation: text(data, 'participation'),
	activities: data.getAll('activities').map(String),
	depth: text(data, 'depth'),
	depthUnit: text(data, 'depthUnit'),
	lesson: text(data, 'lesson'),
	subject: text(data, 'subject'),
	fullLesson: data.has('fullLesson'),
	result: text(data, 'result'),
	score: text(data, 'score'),
	remediation: text(data, 'remediation'),
	professional: text(data, 'professional'),
	professionalMember: text(data, 'professionalMember'),
	professionalRole: text(data, 'professionalRole'),
	notes: text(data, 'notes')
});

const decimal = (minutes: number) => String(Math.round((minutes * 100) / 60) / 100);

/** A record back in the form, for correcting it. The minutes are left out when the times already give them. */
export const toForm = (e: Facts): FormValues => ({
	...e,
	coversFrom: e.coversFrom ?? '',
	startTime: e.startTime ?? '',
	endTime: e.endTime ?? '',
	minutes: e.startTime || e.minutes === null ? '' : String(e.minutes),
	hours: e.minutes === null ? '' : decimal(e.minutes),
	directHours: decimal(e.directMinutes),
	direct: e.directMinutes > 0,
	depth: e.depth === null ? '' : String(e.depth)
});

const professionalOf = (e: Facts) => ({ professional: e.professional, professionalMember: e.professionalMember, professionalRole: e.professionalRole });

/** The next part of a split session: same people and place, starting where the last part ended. What changed is left to choose. */
export const nextPart = (e: LogEntry): FormValues => ({
	onDate: e.endsAt ? zoned(Date.parse(e.endsAt), e.timeZone).date : e.onDate,
	startTime: e.endTime ?? '',
	title: e.title,
	site: e.site,
	participation: e.participation,
	...professionalOf(e)
});

/** Times of a presentation as a starting point. Category and supervision are never filled in: the trainer decides whether it counts. */
export function fromPresentation(session: { startedAt: string; endedAt: string | null; presenter: string; presenterMember: string }, title: string, timeZone: string): FormValues {
	const start = zoned(Date.parse(session.startedAt), timeZone);
	const end = session.endedAt ? zoned(Date.parse(session.endedAt), timeZone) : null;
	return {
		onDate: start.date,
		startTime: start.time,
		endTime: end?.date === start.date && end.time > start.time ? end.time : '',
		title,
		professional: session.presenter,
		professionalMember: session.presenterMember
	};
}

/** The signed-in instructor as the usual supervisor, who can be replaced on the form. */
export function usualProfessional(db: DatabaseSync): FormValues {
	const { trainerName, trainerMember } = getSettings(db);
	return { professional: trainerName, professionalMember: trainerMember };
}

/** The hours table as text for the course page, with the completion dates the trainer confirmed. */
export function hoursView(table: ReturnType<typeof hoursTable>, completed: Record<string, string>) {
	const optional = (minutes: number) => (minutes ? hoursText(minutes) : null);
	const cell = (c: HoursCell) => ({ total: hoursText(c.total), direct: hoursText(c.direct), imported: optional(c.imported), waiting: optional(c.waiting) });
	const cells = (row: { phases: HoursCell[]; all: HoursCell }) => (row.phases.length > 1 ? [...row.phases, row.all] : row.phases).map(cell);
	const { approved, waiting } = table.credit;
	const credit = [approved ? `${hoursText(approved)} approved` : '', waiting ? `${hoursText(waiting)} waiting to be verified` : ''].filter(Boolean).join(', ');
	return {
		phases: table.totals.phases.map((p) => PHASES[p.phase]),
		rows: [
			...table.rows.map((r) => ({ label: r.label, completed: completed[r.category] ?? null, cells: cells(r) })),
			{ label: 'Total', completed: null, cells: cells(table.totals) }
		],
		credit: credit || null,
		excluded: optional(table.excluded.total + table.excluded.waiting)
	};
}
export type HoursView = ReturnType<typeof hoursView>;

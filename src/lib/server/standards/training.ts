import type { MeasuredRule } from './pack.ts';

/** The vocabulary of the training log, shared by standards packs and records, and how packs measure it. */

export const PHASES = { dmc: 'DMC', idc: 'IDC', iec: 'IEC' } as const;
export type Phase = keyof typeof PHASES;

export const CATEGORIES = { academic: 'Academic', confined: 'Confined water', open: 'Open water', excluded: 'Other (does not count)' } as const;
export type Category = keyof typeof CATEGORIES;
export type CountedCategory = Exclude<Category, 'excluded'>;

export const ACTIVITIES = {
	training_dive: 'Training dive',
	guided_dive: 'Guided dive',
	briefing: 'Briefing or debriefing',
	leadership: 'Leadership or management'
} as const;
export type Activity = keyof typeof ACTIVITIES;

export const LESSONS = { academic: 'Academic presentation', confined: 'Confined water lesson', open: 'Open water lesson' } as const;
export type Lesson = keyof typeof LESSONS;

export const SUBJECTS = { physics: 'Physics', physiology: 'Physiology', other: 'Other subject' } as const;
export type Subject = keyof typeof SUBJECTS;

export const ROLES = { instructor: 'Instructor', instructor_trainer: 'Instructor Trainer', course_director: 'Course Director' } as const;
export type ProfessionalRole = keyof typeof ROLES;

export const DEPTH_UNITS = { m: 'metres', ft: 'feet' } as const;
export type DepthUnit = keyof typeof DEPTH_UNITS;

export type LogKind = 'session' | 'external_total' | 'credit' | 'activity' | 'evaluation';

/** The parts of a current log record that measuring needs. */
export interface LogFact {
	kind: LogKind;
	verified: boolean;
	phase: Phase;
	category: Category | '';
	minutes: number | null;
	directMinutes: number;
	professionalRole: ProfessionalRole | '';
	activities: Activity[];
	depth: number | null;
	depthUnit: DepthUnit | '';
	lesson: Lesson | '';
	subject: Subject | '';
	fullLesson: boolean;
	passed: boolean;
}

/** Decimal hours, cut to two places so that a minute short never shows as the full amount. */
export const hoursText = (minutes: number) => `${Math.floor((minutes * 100) / 60) / 100} h`;

/** Minutes from decimal hours such as "7.25". Undefined when it is not a number with at most two decimals. */
export function parseHours(value: string): number | undefined {
	return /^\d{1,4}(\.\d{1,2})?$/.test(value) ? Math.round(Number(value) * 60) : undefined;
}

/** Minutes back as decimal hours for a form; `parseHours()` gives the same minutes again. */
export const hoursValue = (minutes: number) => String(Math.round((minutes * 100) / 60) / 100);

const sum = (list: LogFact[], pick: (f: LogFact) => number) => list.reduce((total, f) => total + pick(f), 0);
const countsAsHours = (f: LogFact) => (f.kind === 'session' || f.kind === 'external_total') && f.category !== 'excluded' && f.category !== '';

export interface Measurement {
	state: 'met' | 'pending';
	detail: string;
}

function measureHours(rule: Extract<MeasuredRule, { kind: 'log_hours' }>, log: LogFact[]): Measurement {
	const need = Math.round(rule.minHours * 60);
	const time = log.filter((f) => countsAsHours(f) && (!rule.phases || rule.phases.includes(f.phase)));
	const qualifies = (f: LogFact) => !rule.supervisedBy || (f.professionalRole !== '' && rule.supervisedBy.includes(f.professionalRole));
	const amount = (f: LogFact) => (rule.direct ? (qualifies(f) ? f.directMinutes : 0) : (f.minutes ?? 0));
	const cap = Math.round((rule.maxCreditHours ?? 0) * 60);
	const credit = (verified: boolean) => sum(log.filter((f) => f.kind === 'credit' && f.verified === verified), (f) => f.minutes ?? 0);
	const approved = Math.min(credit(true), cap);
	const have = sum(time.filter((f) => f.verified), amount) + approved;
	const waiting = sum(time.filter((f) => !f.verified), amount) + Math.min(credit(false), cap - approved);
	const unqualified = rule.direct ? sum(time.filter((f) => !qualifies(f)), (f) => f.directMinutes) : 0;
	const notes = [
		approved ? `includes ${hoursText(approved)} prior credit` : '',
		waiting ? `${hoursText(waiting)} waiting to be verified` : '',
		unqualified ? `${hoursText(unqualified)} not counted: the supervisor's role does not qualify` : ''
	].filter(Boolean);
	return {
		state: have >= need ? 'met' : 'pending',
		detail: [`${hoursText(have)} of ${rule.minHours} h`, ...notes].join(' · ')
	};
}

function measureCount(min: number, records: LogFact[], qualifies: (f: LogFact) => boolean): Measurement {
	const good = records.filter(qualifies);
	const have = good.filter((f) => f.verified).length;
	const notes = [
		good.length > have ? `${good.length - have} waiting to be verified` : '',
		records.length > good.length ? `${records.length - good.length} recorded but not qualifying` : ''
	].filter(Boolean);
	return { state: have >= min ? 'met' : 'pending', detail: [`${have} of ${min}`, ...notes].join(' · ') };
}

/** Compares verified log records with a rule from the standards pack. Every threshold comes from the rule. */
export function measure(rule: MeasuredRule, log: LogFact[]): Measurement {
	switch (rule.kind) {
		case 'log_hours':
			return measureHours(rule, log);
		case 'log_activities':
			return measureCount(
				rule.min,
				log.filter((f) => f.kind === 'activity' && f.activities.includes(rule.activity)),
				(f) =>
					(rule.minMinutes === undefined || (f.minutes ?? 0) >= rule.minMinutes) &&
					(rule.maxDepth === undefined || (f.depth !== null && f.depthUnit !== '' && f.depth <= rule.maxDepth[f.depthUnit]))
			);
		case 'log_evaluations':
			return measureCount(
				rule.min,
				log.filter((f) => f.kind === 'evaluation' && f.phase === rule.phase && f.lesson === rule.lesson && (!rule.subject || f.subject === rule.subject)),
				(f) =>
					f.passed &&
					(rule.minMinutes === undefined || (f.minutes ?? 0) >= rule.minMinutes) &&
					(!rule.fullLesson || f.fullLesson) &&
					(!rule.evaluatedBy || (f.professionalRole !== '' && rule.evaluatedBy.includes(f.professionalRole)))
			);
	}
}

export interface HoursCell {
	/** Verified minutes: all, and directly supervised. */
	total: number;
	direct: number;
	/** The part of the verified total that came from a paper record rather than logged sessions. */
	imported: number;
	/** Recorded but not yet verified. */
	waiting: number;
}

/** Hours by category and phase, for the course page. Time that does not count is kept apart. */
export function hoursTable(log: LogFact[], phases: Phase[]) {
	const cell = (match: (f: LogFact) => boolean): HoursCell => {
		const time = log.filter((f) => (f.kind === 'session' || f.kind === 'external_total') && match(f));
		const verified = time.filter((f) => f.verified);
		return {
			total: sum(verified, (f) => f.minutes ?? 0),
			direct: sum(verified, (f) => f.directMinutes),
			imported: sum(verified.filter((f) => f.kind === 'external_total'), (f) => f.minutes ?? 0),
			waiting: sum(time.filter((f) => !f.verified), (f) => f.minutes ?? 0)
		};
	};
	const counted = (['academic', 'confined', 'open'] as const).map((category) => ({
		category,
		label: CATEGORIES[category],
		phases: phases.map((phase) => ({ phase, ...cell((f) => f.category === category && f.phase === phase) })),
		all: cell((f) => f.category === category)
	}));
	const credit = log.filter((f) => f.kind === 'credit');
	return {
		rows: counted,
		totals: { phases: phases.map((phase) => ({ phase, ...cell((f) => countsAsHours(f) && f.phase === phase) })), all: cell(countsAsHours) },
		excluded: cell((f) => f.category === 'excluded'),
		credit: { approved: sum(credit.filter((f) => f.verified), (f) => f.minutes ?? 0), waiting: sum(credit.filter((f) => !f.verified), (f) => f.minutes ?? 0) }
	};
}

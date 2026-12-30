import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { isIsoDate } from './dates.ts';
import {
	ACTIVITIES,
	CATEGORIES,
	LESSONS,
	PHASES,
	ROLES,
	SUBJECTS,
	type Activity,
	type CountedCategory,
	type DepthUnit,
	type Lesson,
	type Phase,
	type ProfessionalRole,
	type Subject
} from './training.ts';

export const TRACKS = ['dmc', 'idc', 'iec'] as const;
export type Track = (typeof TRACKS)[number];
export const TRACK_LABELS: Record<Track, string> = { dmc: 'Divemaster (DMC)', idc: 'Instructor (IDC)', iec: 'Incoming IEC (IDC elsewhere)' };
export const isTrack = (v: string): v is Track => (TRACKS as readonly string[]).includes(v);

export type Rule =
	| { kind: 'confirm' }
	| { kind: 'min_number'; min: number; unit: string }
	| { kind: 'months_since'; months: number; dateLabel: string }
	| { kind: 'current_until' }
	| { kind: 'medical'; maxMonths: number }
	| { kind: 'attend_within'; months: number; dateLabel: string }
	| { kind: 'all_items' }
	| { kind: 'at_least_items'; min: number }
	| { kind: 'logbook'; options: LogbookOption[] }
	| { kind: 'completed_on'; hoursCategory: CountedCategory; dateLabel: string }
	| MeasuredRule;

/** Enough dives, with this many hours underwater when given. */
export interface LogbookOption {
	dives: number;
	hours?: number;
}

/** Rules measured from the training log. Nobody verifies these by hand: only verified log records count. */
export type MeasuredRule =
	| {
			kind: 'log_hours';
			minHours: number;
			/** Only time in these phases; every phase when absent. */
			phases?: Phase[];
			/** Only directly supervised time, by someone in one of the `supervisedBy` roles. */
			direct?: boolean;
			supervisedBy?: ProfessionalRole[];
			/** Approved prior credit counts, up to this many hours. */
			maxCreditHours?: number;
	  }
	| { kind: 'log_activities'; activity: Activity; min: number; minMinutes?: number; maxDepth?: Record<DepthUnit, number> }
	| {
			kind: 'log_evaluations';
			phase: Phase;
			lesson: Lesson;
			min: number;
			subject?: Subject;
			minMinutes?: number;
			fullLesson?: boolean;
			evaluatedBy?: ProfessionalRole[];
	  };

export const isMeasured = (rule: Rule): rule is MeasuredRule =>
	rule.kind === 'log_hours' || rule.kind === 'log_activities' || rule.kind === 'log_evaluations';

export interface Item {
	id: string;
	label: string;
}

export interface Requirement {
	id: string;
	tracks: Track[];
	category: 'prerequisite' | 'paperwork' | 'training';
	label: string;
	rule: Rule;
	evidence: string;
	source: string;
	items?: Item[];
	allowNotApplicable?: boolean;
	/** A verified record must cite at least one document. */
	requireEvidence?: boolean;
	/** Done by another professional: the record must name who conducted it. */
	requireConductedBy?: boolean;
}

export interface Pack {
	format: 1;
	id: string;
	version: string;
	title: string;
	effectiveDate: string;
	review: { status: 'draft' | 'reviewed'; note: string; reviewedBy?: string; reviewedOn?: string };
	sources: { title: string; url: string; version?: string; sections?: string }[];
	requirements: Requirement[];
}

export interface LoadedPack extends Pack {
	sha256: string;
	file: string;
}

export class PackError extends Error {
	readonly problems: string[];
	constructor(problems: string[]) {
		super(`Invalid standards pack: ${problems.join('; ')}`);
		this.problems = problems;
	}
}

const ID = /^[a-z0-9][a-z0-9._-]*$/;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const isInt = (v: unknown, min: number, max = Number.MAX_SAFE_INTEGER): v is number =>
	Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

const isHours = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && Number.isInteger(Math.round(v * 6000) / 100);
const isKey = <T extends string>(set: Record<T, string>, v: unknown): v is T => typeof v === 'string' && Object.hasOwn(set, v);

/** Checks a rule measured from the training log. A misspelled field is a problem, never a condition quietly left out. */
function validateMeasured(raw: Record<string, unknown>, where: string, problems: string[]): MeasuredRule {
	const known: Record<string, string[]> = {
		log_hours: ['minHours', 'phases', 'direct', 'supervisedBy', 'maxCreditHours'],
		log_activities: ['activity', 'min', 'minMinutes', 'maxDepth'],
		log_evaluations: ['phase', 'lesson', 'min', 'subject', 'minMinutes', 'fullLesson', 'evaluatedBy']
	};
	const bad = (message: string) => problems.push(`${where}: ${message}`);
	for (const key of Object.keys(raw)) if (key !== 'kind' && !known[String(raw.kind)].includes(key)) bad(`unknown rule field ${key}`);
	for (const key of ['supervisedBy', 'evaluatedBy']) {
		const list = raw[key];
		if (list !== undefined && !(Array.isArray(list) && list.length && list.every((r) => isKey(ROLES, r)))) bad(`${key} must list known roles`);
	}
	if (raw.minMinutes !== undefined && !isInt(raw.minMinutes, 1)) bad('minMinutes must be a whole number from 1');
	if (raw.kind === 'log_hours') {
		if (!isHours(raw.minHours)) bad('minHours must be more than 0 and come to whole minutes');
		if (raw.phases !== undefined && !(Array.isArray(raw.phases) && raw.phases.length && raw.phases.every((p) => isKey(PHASES, p)))) bad('phases must list dmc, idc and/or iec');
		if (raw.direct !== undefined && raw.direct !== true) bad('direct must be true or left out');
		if (raw.supervisedBy !== undefined && raw.direct !== true) bad('supervisedBy needs direct');
		if (raw.maxCreditHours !== undefined && (!isHours(raw.maxCreditHours) || raw.direct === true)) bad('maxCreditHours must be more than 0 and cannot be used with direct');
	} else {
		if (!isInt(raw.min, 1)) bad('min must be a whole number from 1');
	}
	if (raw.kind === 'log_activities') {
		if (!isKey(ACTIVITIES, raw.activity)) bad('unknown activity');
		const depth = raw.maxDepth;
		if (depth !== undefined && !(isObject(depth) && Object.keys(depth).length === 2 && isInt(depth.m, 1) && isInt(depth.ft, 1))) bad('maxDepth must give m and ft');
	}
	if (raw.kind === 'log_evaluations') {
		if (!isKey(PHASES, raw.phase)) bad('phase must be dmc, idc or iec');
		if (!isKey(LESSONS, raw.lesson)) bad('unknown lesson');
		if (raw.subject !== undefined && !isKey(SUBJECTS, raw.subject)) bad('unknown subject');
		if (raw.fullLesson !== undefined && raw.fullLesson !== true) bad('fullLesson must be true or left out');
	}
	return structuredClone(raw) as MeasuredRule;
}

function validateRule(raw: unknown, where: string, itemCount: number, problems: string[]): Rule | null {
	if (!isObject(raw)) {
		problems.push(`${where}: rule is missing`);
		return null;
	}
	const needsItems = raw.kind === 'all_items' || raw.kind === 'at_least_items';
	if (needsItems && itemCount === 0) problems.push(`${where}: rule ${raw.kind} needs items`);
	if (!needsItems && itemCount > 0) problems.push(`${where}: only item rules may have items`);
	switch (raw.kind) {
		case 'confirm':
		case 'current_until':
		case 'all_items':
			return { kind: raw.kind };
		case 'min_number':
			if (typeof raw.min !== 'number' || !Number.isFinite(raw.min) || raw.min < 0) problems.push(`${where}: min must be 0 or more`);
			if (!text(raw.unit)) problems.push(`${where}: unit is required`);
			return { kind: 'min_number', min: raw.min as number, unit: text(raw.unit) };
		case 'months_since':
			if (!isInt(raw.months, 1, 600)) problems.push(`${where}: months must be a whole number from 1`);
			if (!text(raw.dateLabel)) problems.push(`${where}: dateLabel is required`);
			return { kind: 'months_since', months: raw.months as number, dateLabel: text(raw.dateLabel) };
		case 'medical':
			if (!isInt(raw.maxMonths, 1, 120)) problems.push(`${where}: maxMonths must be 1 to 120`);
			return { kind: 'medical', maxMonths: raw.maxMonths as number };
		case 'attend_within':
			if (!isInt(raw.months, 1, 600)) problems.push(`${where}: months must be a whole number from 1`);
			if (!text(raw.dateLabel)) problems.push(`${where}: dateLabel is required`);
			return { kind: 'attend_within', months: raw.months as number, dateLabel: text(raw.dateLabel) };
		case 'at_least_items':
			if (!isInt(raw.min, 1)) problems.push(`${where}: min must be a whole number from 1`);
			else if (raw.min > itemCount) problems.push(`${where}: min needs more items than it has`);
			return { kind: 'at_least_items', min: raw.min as number };
		case 'logbook': {
			const options = Array.isArray(raw.options) ? raw.options : [];
			const valid = options.every((o) => isObject(o) && isInt(o.dives, 1) && (o.hours === undefined || isHours(o.hours)));
			if (options.length === 0 || !valid) problems.push(`${where}: options must list dives, with hours where needed`);
			return { kind: 'logbook', options: valid ? options.map((o) => ({ dives: o.dives, ...(o.hours === undefined ? {} : { hours: o.hours }) })) : [] };
		}
		case 'completed_on':
			if (!isKey(CATEGORIES, raw.hoursCategory) || raw.hoursCategory === 'excluded') problems.push(`${where}: hoursCategory must be academic, confined or open`);
			if (!text(raw.dateLabel)) problems.push(`${where}: dateLabel is required`);
			return { kind: 'completed_on', hoursCategory: raw.hoursCategory as CountedCategory, dateLabel: text(raw.dateLabel) };
		case 'log_hours':
		case 'log_activities':
		case 'log_evaluations':
			return validateMeasured(raw, where, problems);
		default:
			problems.push(`${where}: unknown rule kind ${String(raw.kind)}`);
			return null;
	}
}

/** Checks a parsed pack and returns a clean copy. Packs are data only: nothing in them is ever executed. */
export function validatePack(raw: unknown): Pack {
	if (!isObject(raw)) throw new PackError(['pack must be a JSON object']);
	const problems: string[] = [];
	if (raw.format !== 1) problems.push('format must be 1');
	if (!ID.test(text(raw.id))) problems.push('id is required (lowercase letters, digits, . _ -)');
	if (!text(raw.version)) problems.push('version is required');
	if (!text(raw.title)) problems.push('title is required');
	if (!isIsoDate(text(raw.effectiveDate))) problems.push('effectiveDate must be YYYY-MM-DD');
	const review = isObject(raw.review) ? raw.review : {};
	if (review.status !== 'draft' && review.status !== 'reviewed') problems.push('review.status must be draft or reviewed');
	const sources = Array.isArray(raw.sources) ? raw.sources.filter(isObject) : [];
	if (sources.length === 0) problems.push('at least one source is required');

	const seen = new Set<string>();
	const claim = (id: string, where: string) => {
		if (!ID.test(id)) problems.push(`${where}: id is required`);
		else if (seen.has(id)) problems.push(`duplicate id ${id}`);
		seen.add(id);
	};

	const requirements: Requirement[] = [];
	const list = Array.isArray(raw.requirements) ? raw.requirements : [];
	if (list.length === 0) problems.push('requirements must be a non-empty list');
	list.forEach((r, i) => {
		const where = `requirement ${i + 1}`;
		if (!isObject(r)) {
			problems.push(`${where}: must be an object`);
			return;
		}
		const id = text(r.id);
		claim(id, where);
		const tracks = Array.isArray(r.tracks) ? r.tracks.map(text) : [];
		if (tracks.length === 0 || !tracks.every(isTrack)) problems.push(`${where}: tracks must list dmc, idc and/or iec`);
		if (r.category !== 'prerequisite' && r.category !== 'paperwork' && r.category !== 'training') problems.push(`${where}: category must be prerequisite, paperwork or training`);
		if (!text(r.label)) problems.push(`${where}: label is required`);
		const items: Item[] = [];
		if (r.items !== undefined) {
			if (!Array.isArray(r.items)) problems.push(`${where}: items must be a list`);
			else
				r.items.forEach((it, j) => {
					const itemWhere = `${where} item ${j + 1}`;
					const itemId = isObject(it) ? text(it.id) : '';
					claim(itemId, itemWhere);
					if (!isObject(it) || !text(it.label)) problems.push(`${itemWhere}: label is required`);
					items.push({ id: itemId, label: isObject(it) ? text(it.label) : '' });
				});
		}
		for (const flag of ['allowNotApplicable', 'requireEvidence', 'requireConductedBy'] as const) {
			if (r[flag] !== undefined && typeof r[flag] !== 'boolean') problems.push(`${where}: ${flag} must be true or false`);
		}
		if (r.requireConductedBy === true && items.length) problems.push(`${where}: requireConductedBy cannot be used with items`);
		const rule = validateRule(r.rule, where, items.length, problems);
		if (!rule) return;
		requirements.push({
			id,
			tracks: tracks as Track[],
			category: r.category as Requirement['category'],
			label: text(r.label),
			rule,
			evidence: text(r.evidence),
			source: text(r.source),
			...(items.length ? { items } : {}),
			...(r.allowNotApplicable === true ? { allowNotApplicable: true } : {}),
			...(r.requireEvidence === true ? { requireEvidence: true } : {}),
			...(r.requireConductedBy === true ? { requireConductedBy: true } : {})
		});
	});

	if (problems.length) throw new PackError(problems);
	return {
		format: 1,
		id: text(raw.id),
		version: text(raw.version),
		title: text(raw.title),
		effectiveDate: text(raw.effectiveDate),
		review: {
			status: review.status as 'draft' | 'reviewed',
			note: text(review.note),
			...(text(review.reviewedBy) ? { reviewedBy: text(review.reviewedBy) } : {}),
			...(text(review.reviewedOn) ? { reviewedOn: text(review.reviewedOn) } : {})
		},
		sources: sources.map((s) => ({
			title: text(s.title),
			url: text(s.url),
			...(text(s.version) ? { version: text(s.version) } : {}),
			...(text(s.sections) ? { sections: text(s.sections) } : {})
		})),
		requirements
	};
}

export const requirementsFor = (pack: Pack, track: Track) => pack.requirements.filter((r) => r.tracks.includes(track));

export function findRequirement(pack: Pack, id: string): { requirement: Requirement; item?: Item } | undefined {
	for (const requirement of pack.requirements) {
		if (requirement.id === id) return { requirement };
		const item = requirement.items?.find((i) => i.id === id);
		if (item) return { requirement, item };
	}
	return undefined;
}

/** Loads every `*.json` pack in a folder. Invalid files are reported, never partly used. */
export function loadPacks(dir: string): { packs: LoadedPack[]; errors: { file: string; problems: string[] }[] } {
	const packs: LoadedPack[] = [];
	const errors: { file: string; problems: string[] }[] = [];
	if (!existsSync(dir)) return { packs, errors };
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
		const bytes = readFileSync(path.join(dir, file));
		try {
			const pack = validatePack(JSON.parse(bytes.toString('utf8')));
			if (packs.some((p) => p.id === pack.id && p.version === pack.version)) {
				throw new PackError([`${pack.id} version ${pack.version} is already installed`]);
			}
			packs.push({ ...pack, sha256: createHash('sha256').update(bytes).digest('hex'), file });
		} catch (err) {
			errors.push({ file, problems: err instanceof PackError ? err.problems : [`not valid JSON: ${(err as Error).message}`] });
		}
	}
	return { packs, errors };
}

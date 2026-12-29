import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { isIsoDate } from './dates.ts';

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
	| { kind: 'at_least_items'; min: number };

export interface Item {
	id: string;
	label: string;
}

export interface Requirement {
	id: string;
	tracks: Track[];
	category: 'prerequisite' | 'paperwork';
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
		if (r.category !== 'prerequisite' && r.category !== 'paperwork') problems.push(`${where}: category must be prerequisite or paperwork`);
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

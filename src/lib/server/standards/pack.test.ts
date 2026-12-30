import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { tempDir } from '../testing/fixtures.ts';
import { PackError, findRequirement, loadPacks, requirementsFor, validatePack } from './pack.ts';

const REAL = path.join(process.cwd(), 'content', 'standards', 'sdi-part4-0127.json');
const base = () => JSON.parse(readFileSync(REAL, 'utf8'));
let cleanup = () => {};
afterEach(() => cleanup());

describe('the bundled SDI 0127 pack', () => {
	it('is valid and marked as a draft until reviewed', () => {
		const pack = validatePack(base());
		expect(pack.id).toBe('sdi-part4');
		expect(pack.version).toBe('0127');
		expect(pack.review.status).toBe('draft');
	});

	it('splits requirements by track', () => {
		const pack = validatePack(base());
		const dmc = requirementsFor(pack, 'dmc').map((r) => r.id);
		expect(dmc).toContain('dmc.dives');
		expect(dmc).toContain('paper.medical');
		expect(dmc).not.toContain('idc.dives');
	});

	it('has an incoming-IEC track whose IDC completion needs the conducting trainer and evidence', () => {
		const pack = validatePack(base());
		const iec = requirementsFor(pack, 'iec');
		const idc = iec.find((r) => r.id === 'iec.idc_completion');
		expect(idc).toMatchObject({ rule: { kind: 'attend_within', months: 6 }, requireConductedBy: true, requireEvidence: true });
		expect(iec.map((r) => r.id)).toContain('paper.medical');
		expect(iec.map((r) => r.id)).not.toContain('idc.dives');
	});

	it('finds requirements and their items by id', () => {
		const pack = validatePack(base());
		expect(findRequirement(pack, 'idc.dives')?.item).toBeUndefined();
		const found = findRequirement(pack, 'idc.experience_areas.boat');
		expect(found?.requirement.id).toBe('idc.experience_areas');
		expect(found?.item?.label).toBe('Boat');
		expect(findRequirement(pack, 'nope')).toBeUndefined();
	});
});

describe('the bundled packs together', () => {
	const { packs, errors } = loadPacks(path.dirname(REAL));
	const training = packs.at(-1)!;

	it('offers the one with training requirements last, which makes it the default, and keeps the first', () => {
		expect(errors).toEqual([]);
		expect(packs.map((p) => p.version)).toEqual(['0127', '0127r2']);
		expect(training.review.status).toBe('draft');
	});

	it('changes nothing in the first transcription except how the IEC intake hours are measured', () => {
		const first = packs[0].requirements;
		const same = training.requirements.filter((r) => first.some((f) => f.id === r.id));
		expect(same.map((r) => r.id)).toEqual(first.map((r) => r.id));
		expect(same.filter((r) => JSON.stringify(r) !== JSON.stringify(first.find((f) => f.id === r.id))).map((r) => r.id)).toEqual(['iec.supervised_hours']);
	});

	it('has training requirements for every track', () => {
		const count = (track: 'dmc' | 'idc' | 'iec') => requirementsFor(training, track).filter((r) => r.category === 'training').length;
		expect([count('dmc'), count('idc'), count('iec')]).toEqual([13, 15, 9]);
	});
});

describe('validatePack', () => {
	const problems = (mutate: (p: ReturnType<typeof base>) => void) => {
		const p = base();
		mutate(p);
		try {
			validatePack(p);
			return [];
		} catch (err) {
			expect(err).toBeInstanceOf(PackError);
			return (err as PackError).problems;
		}
	};

	it('rejects duplicate ids, including item ids', () => {
		expect(problems((p) => p.requirements.push({ ...p.requirements[0] })).join()).toMatch(/duplicate id dmc.age/);
		expect(problems((p) => (p.requirements[2].items[1].id = 'dmc.specialties.nitrox')).join()).toMatch(/duplicate/);
	});

	it('rejects unknown rule kinds and bad thresholds rather than evaluating anything', () => {
		expect(problems((p) => (p.requirements[0].rule = { kind: 'eval', code: 'process.exit()' })).join()).toMatch(/rule kind/);
		expect(problems((p) => (p.requirements[6].rule.min = -1)).join()).toMatch(/min/);
		expect(problems((p) => (p.requirements[2].items = [])).join()).toMatch(/items/);
		expect(problems((p) => (p.requirements[11].rule.min = 9)).join()).toMatch(/more items/);
	});

	it('validates attend_within and the evidence flags', () => {
		expect(problems((p) => (p.requirements[0].rule = { kind: 'attend_within', months: 0, dateLabel: 'X' })).join()).toMatch(/months/);
		expect(problems((p) => (p.requirements[0].requireEvidence = 'yes')).join()).toMatch(/requireEvidence/);
		expect(problems((p) => (p.requirements[2].requireConductedBy = true)).join()).toMatch(/items/);
	});

	it('validates rules measured from the training log, including misspelled conditions', () => {
		const rule = (value: object) => problems((p) => (p.requirements[0].rule = value)).join();
		const hours = { kind: 'log_hours', minHours: 40 };
		expect(rule({ ...hours, phases: ['idc'], direct: true, supervisedBy: ['instructor'] })).toBe('');
		expect(rule({ ...hours, minHours: 0 })).toMatch(/minHours/);
		expect(rule({ ...hours, minHours: 1.001 })).toMatch(/whole minutes/);
		expect(rule({ ...hours, phases: ['dm'] })).toMatch(/phases/);
		expect(rule({ ...hours, direct: 'yes' })).toMatch(/direct/);
		expect(rule({ ...hours, supervisedBy: ['instructor'] })).toMatch(/needs direct/);
		expect(rule({ ...hours, direct: true, supervisedBy: ['captain'] })).toMatch(/known roles/);
		expect(rule({ ...hours, direct: true, maxCreditHours: 40 })).toMatch(/maxCreditHours/);
		expect(rule({ ...hours, maxCredit: 40 })).toMatch(/unknown rule field maxCredit/);
		const dives = { kind: 'log_activities', activity: 'training_dive', min: 10 };
		expect(rule({ ...dives, minMinutes: 20, maxDepth: { m: 40, ft: 130 } })).toBe('');
		expect(rule({ ...dives, activity: 'nap' })).toMatch(/activity/);
		expect(rule({ ...dives, min: 0 })).toMatch(/min must/);
		expect(rule({ ...dives, minMinutes: 0 })).toMatch(/minMinutes/);
		expect(rule({ ...dives, maxDepth: { m: 40 } })).toMatch(/maxDepth/);
		const lesson = { kind: 'log_evaluations', phase: 'idc', lesson: 'academic', min: 4 };
		expect(rule({ ...lesson, subject: 'physics', fullLesson: true })).toBe('');
		expect(rule({ ...lesson, phase: 'x' })).toMatch(/phase/);
		expect(rule({ ...lesson, lesson: 'x' })).toMatch(/lesson/);
		expect(rule({ ...lesson, subject: 'x' })).toMatch(/subject/);
		expect(rule({ ...lesson, fullLesson: false })).toMatch(/fullLesson/);
	});

	it('validates logbook alternatives and completion dates', () => {
		const rule = (value: object) => problems((p) => (p.requirements[0].rule = value)).join();
		expect(rule({ kind: 'logbook', options: [{ dives: 60 }, { dives: 50, hours: 25 }] })).toBe('');
		expect(rule({ kind: 'logbook', options: [] })).toMatch(/options/);
		expect(rule({ kind: 'logbook', options: [{ dives: 50, hours: '25' }] })).toMatch(/options/);
		expect(rule({ kind: 'completed_on', hoursCategory: 'open', dateLabel: 'Done' })).toBe('');
		expect(rule({ kind: 'completed_on', hoursCategory: 'excluded', dateLabel: '' })).toMatch(/hoursCategory.*dateLabel/);
	});

	it('requires identity, version, dates, tracks and labels', () => {
		expect(problems((p) => delete p.id).join()).toMatch(/id/);
		expect(problems((p) => (p.effectiveDate = '2027-13-01')).join()).toMatch(/effectiveDate/);
		expect(problems((p) => (p.requirements[0].tracks = ['owsi'])).join()).toMatch(/track/);
		expect(problems((p) => (p.requirements[0].label = '')).join()).toMatch(/label/);
		expect(problems((p) => (p.review = { status: 'maybe' })).join()).toMatch(/review/);
		expect(problems((p) => (p.format = 2)).join()).toMatch(/format/);
	});

	it('rejects a non-object', () => {
		expect(() => validatePack(null)).toThrow(PackError);
	});
});

describe('loadPacks', () => {
	it('loads valid packs with a checksum and reports invalid files separately', () => {
		const t = tempDir();
		cleanup = t.cleanup;
		const dir = path.join(t.dir, 'standards');
		mkdirSync(dir);
		writeFileSync(path.join(dir, 'good.json'), readFileSync(REAL));
		writeFileSync(path.join(dir, 'bad.json'), '{"format":1}');
		writeFileSync(path.join(dir, 'broken.json'), '{nope');
		writeFileSync(path.join(dir, 'notes.txt'), 'ignored');
		const { packs, errors } = loadPacks(dir);
		expect(packs).toHaveLength(1);
		expect(packs[0].sha256).toMatch(/^[0-9a-f]{64}$/);
		expect(packs[0].file).toBe('good.json');
		expect(errors.map((e) => e.file).sort()).toEqual(['bad.json', 'broken.json']);
	});

	it('reports a duplicate pack version', () => {
		const t = tempDir();
		cleanup = t.cleanup;
		writeFileSync(path.join(t.dir, 'a.json'), readFileSync(REAL));
		writeFileSync(path.join(t.dir, 'b.json'), readFileSync(REAL));
		const { packs, errors } = loadPacks(t.dir);
		expect(packs).toHaveLength(1);
		expect(errors[0].problems.join()).toMatch(/already installed/);
	});

	it('returns nothing for a missing folder', () => {
		expect(loadPacks('/nonexistent/folder')).toEqual({ packs: [], errors: [] });
	});
});

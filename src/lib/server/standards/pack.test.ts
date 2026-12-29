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

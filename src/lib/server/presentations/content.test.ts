import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../testing/fixtures.ts';
import { loadTopics, resolveSeries, resolveTopic, validateTopic, type Topic } from './content.ts';

const { topics, errors } = loadTopics(path.join(process.cwd(), 'content', 'presentations'));
const problems = (raw: unknown) => {
	try {
		validateTopic(raw);
		return [];
	} catch (err) {
		return (err as { problems: string[] }).problems;
	}
};

describe('bundled topics', () => {
	it('all load, in presentation order', () => {
		expect(errors).toEqual([]);
		expect(topics).toHaveLength(20);
		expect(topics[0].id).toBe('s1.session-zero');
		expect(topics.filter((t) => t.series === 's1')).toHaveLength(10);
	});

	it('keep every slide and question id unique across topics', () => {
		const ids = topics.flatMap((t) => t.slides.flatMap((s) => [s.id, ...s.questions.map((q) => q.id)]));
		expect(new Set(ids).size).toBe(ids.length);
	});

	it('show one to three questions per slide', () => {
		for (const s of topics.flatMap((t) => t.slides)) expect([1, 2, 3], s.id).toContain(s.questions.length);
	});

	it('present student accident insurance only to instructor candidates', () => {
		const ids = (track: 'dmc' | 'idc') => resolveSeries(topics, 's2', track).map((t) => t.id);
		expect(ids('idc')).toContain('s2.student-insurance');
		expect(ids('dmc')).not.toContain('s2.student-insurance');
		expect(ids('dmc')).toHaveLength(7);
	});

	it('give each track its own completion discussion', () => {
		expect(resolveSeries(topics, 'end', 'dmc').map((t) => t.id)).toEqual(['end.dmc.instructor-expectations']);
		expect(resolveSeries(topics, 'end', 'idc').map((t) => t.id)).toEqual(['end.idc.iec-preparation']);
		expect(resolveSeries(topics, 'end', 'iec')).toEqual([]);
	});
});

describe('resolveTopic', () => {
	const topic = (id: string) => topics.find((t) => t.id === id)!;

	it('numbers questions through the topic for the chosen track, including shared slides', () => {
		const r = resolveTopic(topic('s1.role-boundaries'), 'idc')!;
		expect(r.slides.map((s) => s.title)).toEqual(['Candidate versus certified instructor', 'Supervision and authority', 'Shadowing another class']);
		expect(r.slides.flatMap((s) => s.questions.map((q) => q.n))).toEqual([1, 2, 3, 4, 5, 6]);
	});

	it('puts the takeaway on the last slide only', () => {
		const r = resolveTopic(topic('s1.professionalism'), 'dmc')!;
		expect(r.slides.map((s) => s.takeaways.length)).toEqual([0, 1]);
	});

	it('shows track-specific notes to that track only', () => {
		const t = topic('s1.training-records');
		expect(resolveTopic(t, 'dmc')!.notes.join()).toContain('official DM tracking sheet');
		expect(resolveTopic(t, 'dmc')!.notes.join()).not.toContain('IDC/IEC tracking sheet');
		expect(resolveTopic(t, 'idc')!.notes.join()).toContain('IDC/IEC tracking sheet');
	});

	it('is null when no slide applies', () => {
		const t = topic('s1.professionalism');
		expect(resolveTopic({ ...t, slides: t.slides.filter((s) => s.tracks?.includes('dmc')) }, 'idc')).toBeNull();
	});
});

describe('validateTopic', () => {
	const good: Topic = structuredClone(topics[0]);

	it('reports every problem at once', () => {
		const bad = { ...good, format: 2, series: 'x', order: 'a', review: 'maybe', tracks: ['cave'], title: '', script: 'x' };
		expect(problems(bad).join('\n')).toMatch(/unknown field "script"[\s\S]*format[\s\S]*series[\s\S]*order[\s\S]*review[\s\S]*tracks[\s\S]*title/);
	});

	it('rejects duplicate ids, empty slides and wrong shapes', () => {
		expect(problems({ ...good, slides: [good.slides[0], good.slides[0]] }).join()).toContain(`duplicate id ${good.slides[0].id}`);
		expect(problems({ ...good, slides: [] }).join()).toContain('at least one slide');
		expect(problems({ ...good, slides: ['x'] }).join()).toContain('must be an object');
		expect(problems({ ...good, slides: [{ ...good.slides[0], questions: ['x'] }] }).join()).toContain('must be an object with id and text');
		expect(problems({ ...good, presenterNotes: 'x' }).join()).toContain('must be a list');
		expect(problems({ ...good, presenterNotes: Array(61).fill('x') }).join()).toContain('at most 60');
		expect(problems({ ...good, title: 'x'.repeat(161) }).join()).toContain('at most 160');
		expect(problems([])).toEqual(['topic must be a JSON object']);
	});
});

describe('loadTopics', () => {
	it('reports a missing folder, bad JSON and a repeated topic without failing', () => {
		const { dir, cleanup } = tempDir();
		expect(loadTopics(path.join(dir, 'presentations')).errors[0].problems[0]).toContain('missing');
		const folder = path.join(dir, 'p');
		mkdirSync(folder);
		writeFileSync(path.join(folder, 'a.json'), JSON.stringify(topics[0]));
		writeFileSync(path.join(folder, 'b.json'), JSON.stringify(topics[0]));
		writeFileSync(path.join(folder, 'c.json'), '{');
		const r = loadTopics(folder);
		expect(r.topics).toHaveLength(1);
		expect(r.errors.map((e) => e.file)).toEqual(['b.json', 'c.json']);
		cleanup();
	});
});

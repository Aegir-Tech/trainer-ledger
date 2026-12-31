import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../testing/fixtures.ts';
import { loadTopics, presentationsFor, resolvePresentation, resolveSeries, resolveTopic, validateTopic, type ResolvedTopic, type Topic } from './content.ts';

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

describe('presentations of a track', () => {
	const presented = (track: 'dmc' | 'idc') => presentationsFor(track).map((p) => ({ ...p, content: resolvePresentation(topics, p, track) }));
	const count = (content: ResolvedTopic[]) => {
		const slides = content.flatMap((t) => t.slides);
		return [slides.length, slides.flatMap((s) => s.questions).length];
	};
	const REMOVED_FOR_IDC = [
		'How do your professional responsibilities change when you become an instructor?',
		'How does your influence on students change when you become an instructor?',
		'How should you establish expectations and assign responsibilities to Divemasters and assistants?',
		'Where is the line between helping another diver and providing informal training?'
	];

	it('split IDC orientation into four, in order', () => {
		expect(presented('idc').map((p) => [p.title, p.content.map((t) => t.id), ...count(p.content)])).toEqual([
			['Series 1, part 1 of 4: Getting started', ['s1.session-zero', 's1.training-records', 's1.candidate-development'], 6, 16],
			['Series 1, part 2 of 4: Becoming an instructor', ['s1.professional-identity', 's1.role-boundaries', 's1.professionalism'], 7, 15],
			['Series 1, part 3 of 4: Teaching a class', ['s1.communication', 's1.class-workflow'], 5, 12],
			['Series 1, part 4 of 4: Students and certification', ['s1.training-value', 's1.student-development'], 5, 12],
			['Series 2: Professional development', expect.any(Array), 8, 24],
			['Course completion', ['end.idc.iec-preparation'], 2, 4]
		]);
	});

	it('hold every topic of the series in exactly one part, so none is lost or counted twice', () => {
		for (const track of ['dmc', 'idc'] as const) {
			const all = (['s1', 's2', 'end'] as const).flatMap((s) => resolveSeries(topics, s, track).map((t) => t.id));
			expect(presented(track).flatMap((p) => p.content.map((t) => t.id)).sort()).toEqual(all.sort());
		}
	});

	it('leave four questions out for instructor candidates only', () => {
		const asked = (track: 'dmc' | 'idc') => presented(track).flatMap((p) => p.content.flatMap((t) => t.slides.flatMap((s) => s.questions.map((q) => q.text))));
		for (const text of REMOVED_FOR_IDC) expect(asked('idc')).not.toContain(text);
		expect(asked('dmc')).toContain(REMOVED_FOR_IDC[3]);
	});

	// The hashes are of the DMC content from before the IDC was split. Update one only when DMC wording is meant to change.
	it('leave the DMC track as it was: whole series, order, slides, questions, notes and takeaways', () => {
		const sha = (content: ResolvedTopic[]) =>
			createHash('sha256').update(JSON.stringify(content.map(({ version: _, ...t }) => t))).digest('hex').slice(0, 16);
		expect(presented('dmc').map((p) => [p.id, p.title, p.content.length, ...count(p.content), sha(p.content)])).toEqual([
			['s1', 'Series 1: Orientation', 10, 23, 60, '8ce4c35196196742'],
			['s2', 'Series 2: Professional development', 7, 7, 21, '68315f97c608f6b8'],
			['end', 'Course completion', 1, 2, 4, 'e5f3fb45456c4252']
		]);
		expect(resolveSeries(topics, 's1', 'dmc').map((t) => t.id)).toEqual([
			's1.session-zero', 's1.professional-identity', 's1.role-boundaries', 's1.professionalism', 's1.communication',
			's1.training-value', 's1.class-workflow', 's1.student-development', 's1.candidate-development', 's1.training-records'
		]);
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

	it('leaves out questions for other tracks and numbers the rest without a gap', () => {
		const numbers = (track: 'dmc' | 'idc') => resolveTopic(topic('s1.training-value'), track)!.slides.map((s) => s.questions.map((q) => [q.n, q.id.slice(-2)]));
		expect(numbers('dmc')[0]).toEqual([[1, 'q1'], [2, 'q2'], [3, 'q3']]);
		expect(numbers('idc')).toEqual([[[1, 'q1'], [2, 'q3']], [[3, 'q1'], [4, 'q2'], [5, 'q3']]]);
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
		expect(problems({ ...good, slides: [{ ...good.slides[0], questions: [{ id: 'q', text: 'Q?', tracks: ['cave'] }] }] }).join()).toContain('questions[1].tracks: must list');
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

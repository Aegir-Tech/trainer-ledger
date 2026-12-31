import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadTopics, resolveTopic, type Topic } from './content.ts';
import { OVERRIDE_FIELDS, SLIDE_OVERRIDE_FIELDS, applyOverride, customizations, validateOverride, withoutChange, type Override } from './overrides.ts';

const { topics } = loadTopics(path.join(process.cwd(), 'content', 'presentations'));
const topic = topics.find((t) => t.id === 's1.training-value')!;
const [A, B] = topic.slides.map((s) => s.id);
const base = { format: 1, topic: topic.id, baseVersion: topic.version };
const check = (extra: object): Override => validateOverride({ ...base, ...extra }, topics);
const problems = (extra: object) => {
	try {
		check(extra);
		return '';
	} catch (err) {
		return (err as { problems: string[] }).problems.join('\n');
	}
};
const never = () => false;
const template = path.join(process.cwd(), 'content', 'custom-content-template');

describe('validateOverride', () => {
	it('accepts the shipped example', () => {
		const raw = JSON.parse(readFileSync(path.join(template, 'examples', 's1.professionalism.json'), 'utf8'));
		expect(validateOverride(raw, topics).topic).toBe('s1.professionalism');
	});

	it('matches the fields in the shipped schema', () => {
		const schema = JSON.parse(readFileSync(path.join(template, 'schema.json'), 'utf8'));
		expect(Object.keys(schema.properties).sort()).toEqual([...OVERRIDE_FIELDS].sort());
		expect(Object.keys(schema.$defs.slideChange.properties).sort()).toEqual([...SLIDE_OVERRIDE_FIELDS].sort());
	});

	it('rejects unknown ids written against the current version', () => {
		expect(problems({ slides: { nope: { title: 'x' } } })).toContain('no such slide in this topic');
		expect(problems({ slides: { [A]: { questions: { nope: 'x' } } } })).toContain('no such question on this slide');
		expect(problems({ order: ['nope'] })).toContain('no such slide: nope');
		expect(problems({ addSlides: [{ id: 'local.a', title: 'A', questions: [], after: 'nope' }] })).toContain('no such slide to place it after');
	});

	it('keeps unknown ids written against another version', () => {
		expect(problems({ baseVersion: '0.9.0', slides: { gone: { title: 'x' } } })).toBe('');
	});

	it('rejects duplicate ids, unprefixed additions, unknown fields and wrong types', () => {
		const q = { id: 'local.q', text: 'Q?' };
		expect(problems({ slides: { [A]: { addQuestions: [q, q] } } })).toContain('duplicate id local.q');
		expect(problems({ slides: { [A]: { addQuestions: [{ id: 'mine', text: 'Q?' }] } } })).toContain('must start with "local."');
		expect(problems({ requirements: {} })).toContain('unknown field "requirements"');
		expect(problems({ slides: { [A]: { html: '<b>' } } })).toContain('unknown field "html"');
		expect(problems({ slides: { [A]: { hidden: 'yes' } } })).toContain('must be true or false');
		expect(problems({ slides: { [A]: { questions: [] } } })).toContain('must map question ids');
		expect(problems({ slides: { [A]: 1 } })).toContain('must be an object');
		expect(problems({ slides: { 'a/b': {} } })).toContain('must be an id');
		expect(problems({ slides: [] })).toContain('must map slide ids');
		expect(problems({ addSlides: [1] })).toContain('must be an object');
		expect(problems({ format: 3 })).toContain('format');
		expect(() => validateOverride([], topics)).toThrow('JSON object');
	});
});

describe('applyOverride', () => {
	const resolved = (o: Override) => resolveTopic(applyOverride(topic, o), 'dmc')!;

	it('changes wording, adds and hides questions, and renumbers', () => {
		const q = topic.slides[0].questions;
		const r = resolved(
			check({
				title: 'New title',
				takeaway: 'New takeaway',
				presenterNotes: ['Mine', { text: 'IDC only', tracks: ['idc'] }],
				slides: {
					[A]: {
						title: 'Mine',
						questions: { [q[0].id]: 'Reworded?', [q[1].id]: null },
						addQuestions: [{ id: 'local.q', text: 'Extra?' }],
						presenterNotes: ['Slide note'],
						takeaway: 'Slide takeaway'
					}
				}
			})
		);
		expect(r).toMatchObject({ title: 'New title', notes: ['Mine'] });
		expect(r.slides[0]).toMatchObject({ title: 'Mine', notes: ['Slide note'], takeaways: ['Slide takeaway'] });
		expect(r.slides[0].questions.map((x) => [x.n, x.text])).toEqual([[1, 'Reworded?'], [2, q[2].text], [3, 'Extra?']]);
		expect(r.slides[1].takeaways).toEqual(['New takeaway']);
	});

	it('hides a slide, places added slides, and applies a slide or topic track', () => {
		const added = { id: 'local.s', title: 'Local', questions: [{ id: 'local.s.q', text: 'Q?' }] };
		expect(resolved(check({ slides: { [A]: { hidden: true } } })).slides.map((s) => s.id)).toEqual([B]);
		expect(resolved(check({ addSlides: [{ ...added, after: A }] })).slides.map((s) => s.id)).toEqual([A, 'local.s', B]);
		expect(resolved(check({ addSlides: [added] })).slides.map((s) => s.id)).toEqual([A, B, 'local.s']);
		expect(resolved(check({ slides: { [A]: { tracks: ['idc'] } } })).slides.map((s) => s.id)).toEqual([B]);
		expect(resolveTopic(applyOverride(topic, check({ tracks: ['idc'] })), 'dmc')).toBeNull();
	});

	it('keeps a question for its own track when the topic or that question is changed', () => {
		const q = topic.slides[0].questions[1].id;
		const asked = (o: Override, track: 'dmc' | 'idc') => resolveTopic(applyOverride(topic, o), track)!.slides[0].questions.map((x) => x.text);
		const reworded = check({ slides: { [A]: { questions: { [q]: 'Mine?' }, addQuestions: [{ id: 'local.q', text: 'IDC extra?', tracks: ['idc'] }] } } });
		expect(asked(reworded, 'dmc')).toEqual([topic.slides[0].questions[0].text, 'Mine?', topic.slides[0].questions[2].text]);
		expect(asked(reworded, 'idc')).toEqual([topic.slides[0].questions[0].text, topic.slides[0].questions[2].text, 'IDC extra?']);
		expect(asked(check({ title: 'T' }), 'idc')).toHaveLength(2);
	});

	it('reorders, still showing any slide the order leaves out', () => {
		expect(resolved(check({ order: [B, A] })).slides.map((s) => s.id)).toEqual([B, A]);
		expect(resolved(check({ order: [B] })).slides.map((s) => s.id)).toEqual([A, B]);
		const newer: Topic = { ...topic, version: '2.0.0', slides: [...topic.slides, { id: 'new', title: 'New', questions: [] }] };
		expect(applyOverride(newer, check({ order: [B, A] })).slides.map((s) => s.id)).toEqual([B, 'new', A]);
	});
});

describe('customizations', () => {
	const o = check({
		title: 'T',
		tracks: ['dmc'],
		presenterNotes: ['N'],
		takeaway: 'K',
		order: [B, A],
		addSlides: [{ id: 'local.s', title: 'Local', questions: [] }],
		slides: {
			[A]: { title: 'Mine', hidden: true, tracks: ['dmc'], presenterNotes: ['n'], takeaway: 't', addQuestions: [{ id: 'local.q', text: 'Extra?' }] },
			[B]: { questions: { [topic.slides[1].questions[0].id]: null } }
		}
	});
	const states = (current: Topic | undefined, from: Topic | undefined, ack: (p: string, h: string) => boolean = never) =>
		Object.fromEntries(customizations(o, current, from, ack).map((c) => [c.path, c.state]));

	it('are current when nothing moved', () => {
		const s = states(topic, topic);
		expect(new Set(Object.values(s))).toEqual(new Set(['current', 'added']));
		expect(Object.keys(s)).toHaveLength(13);
	});

	it('flag only the field whose default changed, with old, new and custom text', () => {
		const newer = structuredClone(topic);
		newer.slides[0].title = 'Better title';
		const all = customizations(o, newer, topic, never);
		const changed = all.filter((c) => c.state === 'changed');
		expect(changed.map((c) => c.path)).toEqual([`slides/${A}/hidden`, `slides/${A}/title`]);
		expect(changed[1]).toMatchObject({ custom: 'Mine', current: 'Better title', original: topic.slides[0].title });
		expect(states(newer, topic, (p, h) => p === `slides/${A}/title` && h === changed[1].currentHash)[`slides/${A}/title`]).toBe('current');
	});

	it('flag removed ids as orphaned and an unknown base as needing review', () => {
		const smaller = { ...topic, slides: topic.slides.slice(1) };
		expect(states(smaller, topic)[`slides/${A}/title`]).toBe('orphaned');
		expect(states(topic, undefined).title).toBe('unknown_base');
		expect(new Set(Object.values(states(undefined, undefined)))).toEqual(new Set(['orphaned']));
	});
});

describe('changes written before four questions left the IDC', () => {
	const old = (id: string, slideId: string, question: object) => {
		const current = topics.find((t) => t.id === id)!;
		const before = structuredClone({ ...current, version: '1.0.0' });
		const slide = before.slides.find((s) => s.id === slideId)!;
		slide.questions = [...slide.questions.filter((q) => !('id' in question) || q.id !== question.id), question as Topic['slides'][0]['questions'][0]];
		return { current, before };
	};

	it('report a removed question as gone, and still apply everything else', () => {
		const slideId = 's1.professionalism.idc.leading-others';
		const q = `${slideId}.q1`;
		const { current, before } = old('s1.professionalism', slideId, { id: q, text: 'Before?' });
		const raw = { format: 1, topic: current.id, baseVersion: '1.0.0', order: [...current.slides].reverse().map((s) => s.id), slides: { [slideId]: { title: 'Mine', questions: { [q]: 'My wording?' } } } };
		const o = validateOverride(raw, topics);
		const states = Object.fromEntries(customizations(o, current, before, never).map((c) => [c.path, c.state]));
		expect(states).toMatchObject({ [`slides/${slideId}/questions/${q}`]: 'orphaned', [`slides/${slideId}/title`]: 'current' });
		const slides = resolveTopic(applyOverride(current, o), 'idc')!.slides;
		expect(slides.map((s) => s.title)).toEqual(['Trust and reputation', 'Mine']);
		expect(slides.flatMap((s) => s.questions.map((x) => x.text))).not.toContain('My wording?');
		expect(() => validateOverride({ ...raw, baseVersion: current.version }, topics)).toThrow('no such question on this slide');
	});

	it('ask for a review of the question that is now asked of DMCs only', () => {
		const q = topic.slides[0].questions[1];
		const { current, before } = old(topic.id, A, { id: q.id, text: q.text });
		const o = check({ baseVersion: '1.0.0', slides: { [A]: { questions: { [q.id]: 'Mine?' } } } });
		expect(customizations(o, current, before, never)[0]).toMatchObject({ state: 'changed', original: q.text, current: `[dmc] ${q.text}` });
	});
});

describe('withoutChange', () => {
	const q = topic.slides[0].questions[0].id;
	const o = check({
		title: 'T',
		slides: { [A]: { title: 'Mine', questions: { [q]: 'x' } } },
		addSlides: [{ id: 'local.a', title: 'A', questions: [] }, { id: 'local.b', title: 'B', questions: [], after: 'local.a' }],
		order: ['local.a']
	});

	it('drops one field, one question or a whole slide', () => {
		expect(withoutChange(o, 'title')!.title).toBeUndefined();
		expect(withoutChange(o, `slides/${A}/questions/${q}`)!.slides).toEqual({ [A]: { title: 'Mine' } });
		expect(withoutChange(o, `slides/${A}/title`)!.slides).toEqual({ [A]: { questions: { [q]: 'x' } } });
		expect(withoutChange(o, `slides/${A}`)!.slides).toBeUndefined();
		expect(withoutChange(o, 'slides/none/title')).toEqual(o);
	});

	it('drops an added slide and every reference to it', () => {
		const next = withoutChange(o, 'addSlides/local.a')!;
		expect(next.addSlides).toEqual([{ id: 'local.b', title: 'B', questions: [], after: undefined }]);
		expect(next.order).toBeUndefined();
	});

	it('is null when nothing is left', () => {
		expect(withoutChange(check({ title: 'T' }), 'title')).toBeNull();
	});
});

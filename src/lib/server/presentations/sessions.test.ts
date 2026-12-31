import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { setEnrollmentStatus } from '../courses/enrollments.ts';
import { summarize } from '../courses/summary.ts';
import { latestVerifications } from '../courses/verifications.ts';
import type { LoadedPack } from '../standards/pack.ts';
import { enroll, world } from '../testing/world.ts';
import { hash, loadTopics, resolveSeries, type Topic } from './content.ts';
import { coveredSlides, enrollmentProgress, markCovered, sessionCoverage, stillToMark, undoCovered } from './coverage.ts';
import { activeDisplays, createDisplay, displaySession, revokeDisplays } from './displays.ts';
import { addAttendees, attendees, audienceView, endSession, finishSession, getSession, listSessions, moveSession, sessionContent, slidesOf, startSession } from './sessions.ts';

const { topics } = loadTopics(path.join(process.cwd(), 'content', 'presentations'));
const now = new Date('2026-12-30T15:00:00Z');
const later = (hours: number) => new Date(now.getTime() + hours * 3_600_000);
const actor = { user: 't', trainerName: 'Pat Trainer', trainerMember: 'SDI 1' };
const today = '2026-12-30';
const T0 = 's1.session-zero';
const T1 = 's1.professional-identity';

let db: DatabaseSync;
let pack: LoadedPack;
let alex: string;
let sam: string;
beforeEach(() => {
	({ db, pack } = world());
	alex = enroll(db, pack, 'dmc', 'Alex Diver').id;
	sam = enroll(db, pack, 'dmc', 'Sam Diver').id;
});

const start = (enrollmentIds = [alex, sam], content = topics, series = 's1') => startSession(db, content, { series, track: 'dmc', enrollmentIds }, actor, now);
const cover = (id: string, topicId: string, enrollmentIds: string[], slideId?: string, notes = {}) =>
	markCovered(db, id, { topicId, slideId, enrollmentIds, notes }, 't', now, today);
const progress = (id: string, content = topics) => enrollmentProgress(db, content, { id, track: 'dmc' })[0];
const topicState = (id: string, topicId: string, content = topics) => progress(id, content).topics.find((t) => t.id === topicId)!;

describe('startSession', () => {
	it('records the presenter, attendees and a pinned copy of the content', () => {
		const id = start();
		expect(getSession(db, id)).toMatchObject({ presenter: 'Pat Trainer', presenterMember: 'SDI 1', endedAt: null, follow: true, revealed: false });
		expect(attendees(db, id).map((a) => a.fullName)).toEqual(['Alex Diver', 'Sam Diver']);
		expect(listSessions(db)[0].attendees).toEqual(['Alex Diver', 'Sam Diver']);
		expect(sessionContent(db, getSession(db, id)!)).toHaveLength(10);
	});

	it('needs a presenter, a known series with content, and open enrollments in the track', () => {
		const attempt = (input: object, a = actor) => () => startSession(db, topics, { series: 's1', track: 'dmc', enrollmentIds: [alex], ...input }, a, now);
		expect(attempt({}, { ...actor, trainerName: ' ' })).toThrow('Add your name in Settings');
		expect(attempt({ series: 'x' })).toThrow('Choose a presentation');
		expect(attempt({ enrollmentIds: [] })).toThrow('at least one person');
		expect(attempt({ track: 'iec' })).toThrow('no content');
		expect(attempt({ enrollmentIds: [enroll(db, pack, 'idc', 'Ivy').id] })).toThrow('open Divemaster');
		expect(attempt({ enrollmentIds: ['nobody'] })).toThrow('open Divemaster');
		setEnrollmentStatus(db, alex, 'withdrawn', now);
		expect(attempt({})).toThrow('open Divemaster');
		expect(listSessions(db)).toEqual([]);
	});

	it('never changes when the content is edited later', () => {
		const id = start();
		const edited = topics.map((t) => ({ ...t, title: 'Edited' }));
		start([alex], edited);
		expect(sessionContent(db, getSession(db, id)!)[0].title).toBe('Session zero: prerequisites and paperwork');
	});

	it('refuses a snapshot that was altered', () => {
		const id = start();
		db.exec("UPDATE presentation_snapshots SET json = '[]'");
		expect(() => sessionContent(db, getSession(db, id)!)).toThrow('checksum');
	});
});

describe('coverage', () => {
	it('is kept per person, and the next session resumes at what someone missed', () => {
		const first = start();
		cover(first, T0, [alex, sam]);
		cover(first, T1, [alex]);
		expect(topicState(alex, T1).state).toBe('complete');
		expect(topicState(sam, T1)).toMatchObject({ state: 'outstanding', remaining: ['The transition', 'Role modeling'] });
		const second = start([sam]);
		expect(getSession(db, second)!.presenterSlide).toBe('s1.professional-identity.dmc.the-transition');
		const alexNext = start([alex]);
		expect(getSession(db, alexNext)!.presenterSlide).toBe('s1.role-boundaries.dmc.candidate-versus-certified-professional');
	});

	it('is partial until every slide is covered, across sessions', () => {
		cover(start(), T0, [alex], `${T0}.introduction-to-paperwork`, { [alex]: ' Good questions ' });
		expect(topicState(alex, T0)).toMatchObject({ state: 'partial', remaining: ['Reviewing paperwork'], coveredOn: today, notes: ['Good questions'] });
		cover(start(), T0, [alex], `${T0}.reviewing-paperwork`);
		expect(topicState(alex, T0).state).toBe('complete');
		expect(progress(alex).complete).toBe(1);
	});

	it('does not record a covered slide twice, except to add a note', () => {
		const id = start();
		cover(id, T0, [alex]);
		cover(id, T0, [alex]);
		expect(sessionCoverage(db, id)).toHaveLength(2);
		cover(id, T0, [alex], undefined, { [alex]: 'Follow up on forms' });
		expect(sessionCoverage(db, id)).toHaveLength(3);
		expect(topicState(alex, T0).notes).toEqual(['Follow up on forms']);
	});

	it('is corrected by a new record with a reason, even after the session ends', () => {
		const id = start();
		cover(id, T0, [alex, sam]);
		endSession(db, id, now);
		const undo = (reason: string, enrollmentId = alex) => undoCovered(db, id, { topicId: T0, enrollmentId, reason }, 't', later(1), today);
		expect(() => undo(' ')).toThrow('reason');
		expect(() => undo('x'.repeat(501))).toThrow('500');
		undo('Stepped out');
		expect(topicState(alex, T0).state).toBe('outstanding');
		expect(topicState(sam, T0).state).toBe('complete');
		expect(sessionCoverage(db, id).map((r) => r.state)).toEqual(['covered', 'covered', 'covered', 'covered', 'not_covered', 'not_covered']);
		expect(() => undo('Again')).toThrow('Nothing in this presentation');
	});

	it('rejects unknown topics, slides and people, and an ended session', () => {
		const id = start([alex]);
		expect(() => cover(id, 'nope', [alex])).toThrow('topic is not');
		expect(() => cover(id, T0, [alex], 'nope')).toThrow('slide is not');
		expect(() => cover(id, T0, [])).toThrow('who was present');
		expect(() => cover(id, T0, [sam])).toThrow('not attending');
		expect(() => cover(id, T0, [alex], undefined, { [alex]: 'x'.repeat(1001) })).toThrow('1000');
		expect(() => cover('nope', T0, [alex])).toThrow('not found');
		endSession(db, id, now);
		expect(() => cover(id, T0, [alex])).toThrow('has ended');
		expect(coveredSlides(db, alex).size).toBe(0);
	});

	it('stays complete when the content changes or the topic is removed', () => {
		cover(start(), T0, [alex]);
		const grown: Topic[] = topics.map((t) => (t.id === T0 ? { ...t, slides: [...t.slides, { id: 'new', title: 'New', questions: [] }] } : t));
		expect(topicState(alex, T0, grown)).toMatchObject({ state: 'complete', earlierContent: true, remaining: [] });
		expect(topicState(sam, T0, grown).remaining).toContain('New');
		const removed = topics.filter((t) => t.id !== T0);
		expect(topicState(alex, T0, removed)).toMatchObject({ state: 'complete', earlierContent: true });
		expect(progress(sam, removed).topics.some((t) => t.id === T0)).toBe(false);
	});

	it('never changes a requirement', () => {
		const outstanding = () => summarize(pack, 'dmc', latestVerifications(db, alex), today, 30, {}).outstanding;
		const before = outstanding();
		const id = start();
		for (const t of sessionContent(db, getSession(db, id)!)) cover(id, t.id, [alex]);
		expect(progress(alex).complete).toBe(10);
		expect(outstanding()).toBe(before);
	});
});

describe('finishing on the last slide', () => {
	const END = 'end.dmc.instructor-expectations';
	const SLIDES = [`${END}.expectations-after-certification`, `${END}.setting-expectations`];
	const completion = (ids = [alex, sam]) => start(ids, topics, 'end');
	const left = (id: string) => stillToMark(db, getSession(db, id)!);
	const ended = (id: string) => getSession(db, id)!.endedAt;

	it('stays open while anyone attending has a slide to mark, and says who and how much', () => {
		const id = completion();
		cover(id, END, [alex]);
		cover(id, END, [sam], SLIDES[0]);
		expect(left(id)).toMatchObject([{ topicId: END, slides: 2, people: [{ id: sam, name: 'Sam Diver', left: 1 }] }]);
		expect(finishSession(db, id, now)).toBe(false);
		expect(ended(id)).toBeNull();
		cover(id, END, [sam], SLIDES[1]);
		expect(left(id)).toEqual([]);
		expect(finishSession(db, id, now)).toBe(true);
		expect(ended(id)).toBe(now.toISOString());
	});

	it('lists every topic of the presentation that is left, in order', () => {
		const id = start([alex]);
		cover(id, T1, [alex]);
		const all = sessionContent(db, getSession(db, id)!).map((t) => t.id);
		expect(left(id).map((t) => t.topicId)).toEqual(all.filter((t) => t !== T1));
	});

	it('counts an earlier presentation, but not a corrected mark or someone who is not attending', () => {
		const first = completion([alex]);
		cover(first, END, [alex]);
		const second = completion([alex]);
		expect(left(second)).toEqual([]);
		undoCovered(db, first, { topicId: END, enrollmentId: alex, reason: 'Wrong person' }, 't', now, today);
		expect(finishSession(db, second, now)).toBe(false);
		cover(second, END, [alex]);
		addAttendees(db, second, [sam], 't', now);
		expect(left(second)[0].people.map((p) => p.id)).toEqual([sam]);
	});

	it('judges the wording the presentation started with', () => {
		const id = completion([alex]);
		cover(id, END, [alex]);
		const grown = topics.map((t) => (t.id === END ? { ...t, slides: [...t.slides, { id: 'new', title: 'New', questions: [] }] } : t));
		const next = start([alex], grown, 'end');
		expect(finishSession(db, id, now)).toBe(true);
		expect(left(next)[0].people).toEqual([{ id: alex, name: 'Alex Diver', left: 1 }]);
	});

	it('is content with one that already ended, and refuses an unknown one', () => {
		const id = completion();
		endSession(db, id, now);
		expect(finishSession(db, id, later(1))).toBe(true);
		expect(ended(id)).toBe(now.toISOString());
		expect(() => finishSession(db, 'nope', now)).toThrow('not found');
	});
});

describe('moving through a session', () => {
	const slides = () => slidesOf(sessionContent(db, getSession(db, listSessions(db)[0].id)!)).map((s) => s.slide.id);

	it('moves the audience with the presenter until following is off', () => {
		const id = start();
		const [a, b, c] = slides();
		moveSession(db, id, { slide: b, revealed: true });
		expect(getSession(db, id)).toMatchObject({ presenterSlide: b, audienceSlide: b, revealed: true });
		moveSession(db, id, { follow: false });
		moveSession(db, id, { slide: c });
		expect(getSession(db, id)).toMatchObject({ presenterSlide: c, audienceSlide: b, revealed: true });
		moveSession(db, id, { show: a });
		expect(getSession(db, id)).toMatchObject({ presenterSlide: c, audienceSlide: a, revealed: false });
		moveSession(db, id, { follow: true });
		expect(getSession(db, id)!.audienceSlide).toBe(c);
	});

	it('rejects slides outside the presentation and changes after the end', () => {
		const id = start();
		expect(() => moveSession(db, id, { slide: 'nope' })).toThrow('not in this presentation');
		endSession(db, id, now);
		expect(() => moveSession(db, id, { paused: true })).toThrow('has ended');
		expect(() => endSession(db, id, now)).toThrow('has ended');
		expect(() => addAttendees(db, id, [alex], 't', now)).toThrow('has ended');
	});

	it('lets someone join late', () => {
		const id = start([alex]);
		addAttendees(db, id, [sam, sam], 't', now);
		expect(attendees(db, id)).toHaveLength(2);
		expect(() => addAttendees(db, id, [], 't', now)).toThrow('who is joining');
		expect(() => addAttendees(db, id, ['nobody'], 't', now)).toThrow('open Divemaster');
	});
});

describe('audience displays', () => {
	it('receive only the slide, and the takeaway once revealed', () => {
		const id = start();
		moveSession(db, id, { slide: `${T0}.reviewing-paperwork` });
		const view = () => audienceView(db, getSession(db, id)!);
		expect(Object.keys(view())).toEqual(['state', 'topic', 'slide', 'questions', 'takeaways']);
		expect(view()).toMatchObject({ slide: 'Reviewing paperwork', takeaways: [] });
		expect(JSON.stringify(view())).not.toMatch(/Alex|Pat|Review for completeness/);
		moveSession(db, id, { revealed: true });
		expect(JSON.stringify(view())).toContain('Explain the process');
		moveSession(db, id, { paused: true });
		expect(view()).toEqual({ state: 'paused' });
	});

	it('store only a hash, and stop when revoked, expired or ended', () => {
		const id = start();
		const token = createDisplay(db, id, now);
		expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
		expect(JSON.stringify(db.prepare('SELECT * FROM presentation_displays').all())).not.toContain(token);
		expect(displaySession(db, token, now)).toBe(id);
		expect(displaySession(db, 'x'.repeat(43), now)).toBeUndefined();
		expect(displaySession(db, token, later(12))).toBeUndefined();
		const other = createDisplay(db, id, now);
		expect(displaySession(db, token, now)).toBe(id);
		expect(activeDisplays(db, id, now)).toBe(2);
		revokeDisplays(db, id, now);
		expect([token, other].map((t) => displaySession(db, t, now))).toEqual([undefined, undefined]);
		const last = createDisplay(db, id, now);
		endSession(db, id, now);
		expect(displaySession(db, last, now)).toBeUndefined();
	});
});

describe('IDC orientation in four parts', () => {
	const PARTS = ['s1.getting-started', 's1.becoming-an-instructor', 's1.teaching-a-class', 's1.students-and-certification'];
	let ivy: string;
	beforeEach(() => {
		ivy = enroll(db, pack, 'idc', 'Ivy Diver').id;
	});
	const begin = (series: string, content = topics) => startSession(db, content, { series, track: 'idc', enrollmentIds: [ivy] }, actor, now);
	const parts = (content = topics) => enrollmentProgress(db, content, { id: ivy, track: 'idc' });
	const done = (content = topics) => parts(content).map((p) => `${p.complete}/${p.topics.length}`);
	const session = (id: string) => getSession(db, id)!;
	const first = (id: string) => sessionContent(db, session(id))[0].id;

	/** A session as the app stored it when the whole series was one presentation, with the questions of that time. */
	function wholeSeries(): string {
		const before = structuredClone(topics);
		before.find((t) => t.id === 's1.training-value')!.slides[0].questions.forEach((q) => delete q.tracks);
		const content = resolveSeries(before, 's1', 'idc');
		const json = JSON.stringify(content);
		const slide = content[0].slides[0].id;
		db.prepare('INSERT INTO presentation_snapshots (sha256, json, created_at) VALUES (?, ?, ?)').run(hash(json), json, now.toISOString());
		db.prepare(
			`INSERT INTO presentation_sessions (id, series, track, snapshot_sha256, presenter, started_at, started_by, presenter_slide, audience_slide)
			 VALUES ('old', 's1', 'idc', ?, 'Pat Trainer', ?, 't', ?, ?)`
		).run(hash(json), now.toISOString(), slide, slide);
		addAttendees(db, 'old', [ivy], 't', now);
		return 'old';
	}

	it('starts each part on its own, named and stored under the same series', () => {
		const ids = PARTS.map((p) => begin(p));
		expect(ids.map((id) => session(id).title)).toEqual([
			'Series 1, part 1 of 4: Getting started',
			'Series 1, part 2 of 4: Becoming an instructor',
			'Series 1, part 3 of 4: Teaching a class',
			'Series 1, part 4 of 4: Students and certification'
		]);
		expect(ids.map((id) => session(id).series)).toEqual(['s1', 's1', 's1', 's1']);
		expect(ids.map(first)).toEqual(['s1.session-zero', 's1.professional-identity', 's1.communication', 's1.training-value']);
		expect(listSessions(db).map((s) => s.title)).toContain('Series 1, part 4 of 4: Students and certification');
		expect(session(start()).title).toBe('Series 1: Orientation');
	});

	it('no longer starts the whole series for the IDC, nor a part of it for the DMC', () => {
		expect(() => begin('s1')).toThrow('Choose a presentation');
		expect(() => start([alex], topics, PARTS[0])).toThrow('Choose a presentation');
	});

	it('counts each topic in one part, and ends a part when its own topics are marked', () => {
		expect(done()).toEqual(['0/3', '0/3', '0/2', '0/2', '0/8', '0/1']);
		const id = begin(PARTS[2]);
		cover(id, 's1.communication', [ivy]);
		expect(finishSession(db, id, now)).toBe(false);
		cover(id, 's1.class-workflow', [ivy]);
		expect(finishSession(db, id, now)).toBe(true);
		expect(done()).toEqual(['0/3', '0/3', '2/2', '0/2', '0/8', '0/1']);
	});

	it('carries over what was covered in one long presentation', () => {
		const id = wholeSeries();
		cover(id, 's1.session-zero', [ivy]);
		cover(id, 's1.training-records', [ivy], 's1.training-records.idc.tracking-progress');
		cover(id, 's1.training-value', [ivy]);
		expect(done().slice(0, 4)).toEqual(['1/3', '0/3', '0/2', '1/2']);
		expect(session(begin(PARTS[0])).presenterSlide).toBe('s1.training-records.idc.verification-and-planning');
		for (const t of sessionContent(db, session(id))) cover(id, t.id, [ivy]);
		expect(done().slice(0, 4)).toEqual(['3/3', '3/3', '2/2', '2/2']);
	});

	it('keeps a long presentation as it was started: shown, moved, marked, corrected and ended', () => {
		const id = wholeSeries();
		begin(PARTS[0]);
		expect(session(id).title).toBe('Series 1: Orientation');
		expect(listSessions(db).map((s) => s.title)).toContain('Series 1: Orientation');
		expect(sessionContent(db, session(id))).toHaveLength(10);
		moveSession(db, id, { slide: 's1.training-value.value-and-boundaries' });
		expect(audienceView(db, session(id))).toMatchObject({ questions: [{ n: 1 }, { n: 2, text: 'Where is the line between helping another diver and providing informal training?' }, { n: 3 }] });
		cover(id, 's1.training-value', [ivy]);
		expect(finishSession(db, id, now)).toBe(false);
		endSession(db, id, now);
		expect(session(id)).toMatchObject({ title: 'Series 1: Orientation', endedAt: now.toISOString() });
		undoCovered(db, id, { topicId: 's1.training-value', enrollmentId: ivy, reason: 'Stepped out' }, 't', later(1), today);
		expect(done().slice(0, 4)).toEqual(['0/3', '0/3', '0/2', '0/2']);
	});

	it('shows a topic that has since been removed in its own part only', () => {
		const id = begin(PARTS[0]);
		cover(id, 's1.session-zero', [ivy]);
		const removed = topics.filter((t) => t.id !== 's1.session-zero');
		expect(done(removed)).toEqual(['1/3', '0/3', '0/2', '0/2', '0/8', '0/1']);
	});

	it('leaves a part out when the trainer hides everything in it', () => {
		const gone = topics.map((t) => (['s1.communication', 's1.class-workflow'].includes(t.id) ? { ...t, tracks: ['dmc' as const] } : t));
		expect(parts(gone).map((p) => p.id)).toEqual([PARTS[0], PARTS[1], PARTS[3], 's2', 'end']);
		expect(() => begin(PARTS[2], gone)).toThrow('no content');
	});
});

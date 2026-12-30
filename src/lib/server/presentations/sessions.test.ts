import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, it } from 'vitest';
import { setEnrollmentStatus } from '../courses/enrollments.ts';
import { summarize } from '../courses/summary.ts';
import { latestVerifications } from '../courses/verifications.ts';
import type { LoadedPack } from '../standards/pack.ts';
import { enroll, world } from '../testing/world.ts';
import { loadTopics, type Topic } from './content.ts';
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

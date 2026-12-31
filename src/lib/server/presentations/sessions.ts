import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getEnrollment, type Enrollment } from '../courses/enrollments.ts';
import type { Actor } from '../courses/verifications.ts';
import { TRACK_LABELS, type Track } from '../standards/pack.ts';
import { SERIES, hash, presentationsFor, resolvePresentation, type ResolvedTopic, type Series, type Topic } from './content.ts';
import { coveredSlides, stillToMark } from './coverage.ts';
import { revokeDisplays } from './displays.ts';

/** A problem with the input the user can fix; its message is safe to show. */
export class PresentationError extends Error {}
const fail = (message: string): never => {
	throw new PresentationError(message);
};

export interface Session {
	id: string;
	series: Series;
	/** The presentation as it was called when this session started. */
	title: string;
	track: Track;
	snapshotSha256: string;
	presenter: string;
	presenterMember: string;
	startedAt: string;
	endedAt: string | null;
	/** Where the presenter is, and what the audience sees. They differ while the presenter looks ahead. */
	presenterSlide: string;
	audienceSlide: string;
	/** The audience slide's takeaway is showing. */
	revealed: boolean;
	paused: boolean;
	/** The audience moves with the presenter. */
	follow: boolean;
}

interface Row {
	id: string;
	series: Series;
	/** Null when the session covers the whole series. */
	part_title: string | null;
	track: Track;
	snapshot_sha256: string;
	presenter: string;
	presenter_member: string;
	started_at: string;
	ended_at: string | null;
	presenter_slide: string;
	audience_slide: string;
	revealed: number;
	paused: number;
	follow: number;
}

const SELECT = `SELECT s.*, json_extract(c.json, '$[0].presentation') AS part_title
	FROM presentation_sessions s JOIN presentation_snapshots c ON c.sha256 = s.snapshot_sha256`;

const toSession = (r: Row): Session => ({
	id: r.id,
	series: r.series,
	title: r.part_title ?? SERIES[r.series],
	track: r.track,
	snapshotSha256: r.snapshot_sha256,
	presenter: r.presenter,
	presenterMember: r.presenter_member,
	startedAt: r.started_at,
	endedAt: r.ended_at,
	presenterSlide: r.presenter_slide,
	audienceSlide: r.audience_slide,
	revealed: r.revealed === 1,
	paused: r.paused === 1,
	follow: r.follow === 1
});

export const slidesOf = (topics: ResolvedTopic[]) => topics.flatMap((topic) => topic.slides.map((slide) => ({ topic, slide })));

const attendable = (e: Enrollment | undefined, track: Track): e is Enrollment =>
	e !== undefined && e.track === track && (e.status === 'preparing' || e.status === 'in_training');

function attend(db: DatabaseSync, sessionId: string, track: Track, enrollmentIds: string[], user: string, now: Date) {
	const add = db.prepare('INSERT OR IGNORE INTO presentation_attendance (session_id, enrollment_id, added_at, added_by) VALUES (?, ?, ?, ?)');
	for (const id of enrollmentIds) {
		if (!attendable(getEnrollment(db, id), track)) fail(`Choose people with an open ${TRACK_LABELS[track]} course.`);
		add.run(sessionId, id, now.toISOString(), user);
	}
}

/**
 * Starts a session pinned to the content as it is now, at the first slide someone attending has not covered.
 * Later content changes never alter it. `series` is the id of a presentation for the track: a series, or a part of one.
 */
export function startSession(
	db: DatabaseSync,
	topics: Topic[],
	input: { series: string; track: Track; enrollmentIds: string[] },
	actor: Actor,
	now: Date
): string {
	const presentation = presentationsFor(input.track).find((p) => p.id === input.series) ?? fail('Choose a presentation.');
	const presenter = actor.trainerName.trim() || fail('Add your name in Settings first: you are recorded as the presenter.');
	const enrollmentIds = [...new Set(input.enrollmentIds)];
	if (enrollmentIds.length === 0) fail('Choose at least one person attending.');
	const resolved = resolvePresentation(topics, presentation, input.track);
	if (resolved.length === 0) fail('That presentation has no content for this course.');
	const json = JSON.stringify(resolved);
	const sha256 = hash(json);
	const covered = enrollmentIds.map((id) => coveredSlides(db, id));
	const slides = slidesOf(resolved);
	const first = (slides.find(({ slide }) => covered.some((c) => !c.has(slide.id))) ?? slides[0]).slide.id;
	const id = randomUUID();
	db.exec('BEGIN IMMEDIATE');
	try {
		db.prepare('INSERT OR IGNORE INTO presentation_snapshots (sha256, json, created_at) VALUES (?, ?, ?)').run(sha256, json, now.toISOString());
		db.prepare(
			`INSERT INTO presentation_sessions (id, series, track, snapshot_sha256, presenter, presenter_member, started_at, started_by, presenter_slide, audience_slide)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
		).run(id, presentation.series, input.track, sha256, presenter, actor.trainerMember.trim(), now.toISOString(), actor.user, first, first);
		attend(db, id, input.track, enrollmentIds, actor.user, now);
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
	return id;
}

export function getSession(db: DatabaseSync, id: string): Session | undefined {
	const row = db.prepare(`${SELECT} WHERE s.id = ?`).get(id) as Row | undefined;
	return row && toSession(row);
}

export function listSessions(db: DatabaseSync): (Session & { attendees: string[] })[] {
	const names = db.prepare(
		`SELECT p.full_name AS name FROM presentation_attendance a JOIN enrollments e ON e.id = a.enrollment_id JOIN people p ON p.id = e.person_id
		 WHERE a.session_id = ? ORDER BY lower(p.full_name)`
	);
	return (db.prepare(`${SELECT} ORDER BY s.started_at DESC, s.rowid DESC`).all() as unknown as Row[]).map((r) => ({
		...toSession(r),
		attendees: (names.all(r.id) as { name: string }[]).map((n) => n.name)
	}));
}

/** The content a session was started with. Its hash is checked, so an altered record cannot pass as the original. */
export function sessionContent(db: DatabaseSync, session: Pick<Session, 'snapshotSha256'>): ResolvedTopic[] {
	const { json } = db.prepare('SELECT json FROM presentation_snapshots WHERE sha256 = ?').get(session.snapshotSha256) as { json: string };
	if (hash(json) !== session.snapshotSha256) throw new Error('The recorded presentation content failed its checksum.');
	return JSON.parse(json);
}

export function attendees(db: DatabaseSync, sessionId: string): Enrollment[] {
	const rows = db.prepare('SELECT enrollment_id AS id FROM presentation_attendance WHERE session_id = ?').all(sessionId) as { id: string }[];
	return rows.map((r) => getEnrollment(db, r.id)!).sort((a, b) => a.fullName.localeCompare(b.fullName));
}

function openSession(db: DatabaseSync, id: string): Session {
	const session = getSession(db, id) ?? fail('Presentation not found.');
	if (session.endedAt) fail('This presentation has ended.');
	return session;
}

export function addAttendees(db: DatabaseSync, sessionId: string, enrollmentIds: string[], user: string, now: Date): void {
	const session = openSession(db, sessionId);
	if (enrollmentIds.length === 0) fail('Choose who is joining.');
	db.exec('BEGIN IMMEDIATE');
	try {
		attend(db, sessionId, session.track, enrollmentIds, user, now);
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
}

export interface Move {
	/** Move the presenter here; the audience comes along while it follows. */
	slide?: string;
	/** Show this slide to the audience, wherever the presenter is. */
	show?: string;
	revealed?: boolean;
	paused?: boolean;
	follow?: boolean;
}

/** Applies an absolute position, so a repeated or late request cannot skip a slide. */
export function moveSession(db: DatabaseSync, sessionId: string, move: Move): void {
	const s = openSession(db, sessionId);
	const known = new Set(slidesOf(sessionContent(db, s)).map(({ slide }) => slide.id));
	for (const id of [move.slide, move.show]) if (id !== undefined && !known.has(id)) fail('That slide is not in this presentation.');
	const follow = move.follow ?? s.follow;
	const presenter = move.slide ?? s.presenterSlide;
	const audience = move.show ?? (follow ? presenter : s.audienceSlide);
	const revealed = move.revealed ?? (audience === s.audienceSlide && s.revealed);
	db.prepare('UPDATE presentation_sessions SET presenter_slide = ?, audience_slide = ?, revealed = ?, paused = ?, follow = ? WHERE id = ?').run(
		presenter,
		audience,
		Number(revealed),
		Number(move.paused ?? s.paused),
		Number(follow),
		sessionId
	);
}

/** Ends a session and cuts off every audience display. */
export function endSession(db: DatabaseSync, sessionId: string, now: Date): void {
	openSession(db, sessionId);
	db.exec('BEGIN IMMEDIATE');
	try {
		db.prepare('UPDATE presentation_sessions SET ended_at = ? WHERE id = ?').run(now.toISOString(), sessionId);
		revokeDisplays(db, sessionId, now);
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
}

/**
 * What "End presentation" on the last slide does: ends the session unless someone attending still has a topic to mark,
 * because nothing can be marked afterwards. Says whether the session is over, also when it had already ended.
 */
export function finishSession(db: DatabaseSync, sessionId: string, now: Date): boolean {
	const session = getSession(db, sessionId) ?? fail('Presentation not found.');
	if (session.endedAt) return true;
	if (stillToMark(db, session).length > 0) return false;
	endSession(db, sessionId, now);
	return true;
}

export type AudienceView =
	| { state: 'paused' }
	| { state: 'live'; topic: string; slide: string; questions: { n: number; text: string }[]; takeaways: string[] };

/** Exactly what an audience display may receive. Built field by field: notes, names and ids never pass through. */
export function audienceView(db: DatabaseSync, session: Session): AudienceView {
	if (session.paused) return { state: 'paused' };
	const { topic, slide } = slidesOf(sessionContent(db, session)).find((x) => x.slide.id === session.audienceSlide)!;
	return {
		state: 'live',
		topic: topic.title,
		slide: slide.title,
		questions: slide.questions.map((q) => ({ n: q.n, text: q.text })),
		takeaways: session.revealed ? [...slide.takeaways] : []
	};
}

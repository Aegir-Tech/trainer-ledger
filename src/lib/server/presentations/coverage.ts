import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { Track } from '../standards/pack.ts';
import { presentationsFor, resolvePresentation, type ResolvedTopic, type Series, type Topic } from './content.ts';
import { PresentationError, attendees, getSession, sessionContent, type Session } from './sessions.ts';

const fail = (message: string): never => {
	throw new PresentationError(message);
};

export interface CoverageRecord {
	id: string;
	sessionId: string;
	enrollmentId: string;
	topicId: string;
	slideId: string;
	state: 'covered' | 'not_covered';
	coveredOn: string;
	notes: string;
	reason: string;
	recordedAt: string;
	recordedBy: string;
}

const COLUMNS = `id, session_id AS sessionId, enrollment_id AS enrollmentId, topic_id AS topicId, slide_id AS slideId, state,
	covered_on AS coveredOn, notes, reason, recorded_at AS recordedAt, recorded_by AS recordedBy`;

function records(db: DatabaseSync, column: 'session_id' | 'enrollment_id', id: string): CoverageRecord[] {
	return db.prepare(`SELECT ${COLUMNS} FROM presentation_coverage WHERE ${column} = ? ORDER BY recorded_at, rowid`).all(id) as unknown as CoverageRecord[];
}

/** Every record made in a session, oldest first. */
export const sessionCoverage = (db: DatabaseSync, sessionId: string) => records(db, 'session_id', sessionId);

/** The slides an enrollment has covered in any session, with the record that says so. The newest record wins. */
export function coveredSlides(db: DatabaseSync, enrollmentId: string): Map<string, CoverageRecord> {
	const latest = new Map(records(db, 'enrollment_id', enrollmentId).map((r) => [r.slideId, r]));
	return new Map([...latest].filter(([, r]) => r.state === 'covered'));
}

export interface Unmarked {
	topicId: string;
	title: string;
	slides: number;
	/** Who is attending and still needs this topic, with how many of its slides are not marked. */
	people: { id: string; name: string; left: number }[];
}

/** The topics of a session that someone attending has not covered, here or in an earlier session. */
export function stillToMark(db: DatabaseSync, session: Session): Unmarked[] {
	const people = attendees(db, session.id).map((p) => ({ id: p.id, name: p.fullName, covered: coveredSlides(db, p.id) }));
	return sessionContent(db, session)
		.map((t) => ({
			topicId: t.id,
			title: t.title,
			slides: t.slides.length,
			people: people
				.map(({ id, name, covered }) => ({ id, name, left: t.slides.filter((s) => !covered.has(s.id)).length }))
				.filter((p) => p.left > 0)
		}))
		.filter((t) => t.people.length > 0);
}

function append(db: DatabaseSync, rows: Omit<CoverageRecord, 'id' | 'recordedAt'>[], now: Date) {
	const put = db.prepare(
		`INSERT INTO presentation_coverage (id, session_id, enrollment_id, topic_id, slide_id, state, covered_on, notes, reason, recorded_at, recorded_by)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
	);
	db.exec('BEGIN IMMEDIATE');
	try {
		for (const r of rows) {
			put.run(randomUUID(), r.sessionId, r.enrollmentId, r.topicId, r.slideId, r.state, r.coveredOn, r.notes, r.reason, now.toISOString(), r.recordedBy);
		}
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}
}

/**
 * Records that the chosen attendees covered a slide, or a whole topic when `slideId` is omitted.
 * It says what was discussed, never that a requirement is met or that hours were earned.
 */
export function markCovered(
	db: DatabaseSync,
	sessionId: string,
	input: { topicId: string; slideId?: string; enrollmentIds: string[]; notes: Record<string, string> },
	user: string,
	now: Date,
	today: string
): void {
	const session = getSession(db, sessionId) ?? fail('Presentation not found.');
	if (session.endedAt) fail('This presentation has ended.');
	const topic = sessionContent(db, session).find((t) => t.id === input.topicId) ?? fail('That topic is not in this presentation.');
	const slides = topic.slides.filter((s) => input.slideId === undefined || s.id === input.slideId);
	if (slides.length === 0) fail('That slide is not in this topic.');
	const people = [...new Set(input.enrollmentIds)];
	if (people.length === 0) fail('Choose who was present for this.');
	const present = db.prepare('SELECT 1 FROM presentation_attendance WHERE session_id = ? AND enrollment_id = ?');
	const rows = people.flatMap((enrollmentId) => {
		if (!present.get(sessionId, enrollmentId)) fail('Someone chosen is not attending this presentation.');
		const notes = (input.notes[enrollmentId] ?? '').trim();
		if (notes.length > 1000) fail('Notes are limited to 1000 characters.');
		const covered = coveredSlides(db, enrollmentId);
		// A slide already covered is recorded again only to carry a new note.
		return slides
			.filter((s, i) => !covered.has(s.id) || (notes && i === slides.length - 1))
			.map((s) => ({
				sessionId,
				enrollmentId,
				topicId: topic.id,
				slideId: s.id,
				state: 'covered' as const,
				coveredOn: today,
				notes: s === slides[slides.length - 1] ? notes : '',
				reason: '',
				recordedBy: user
			}));
	});
	append(db, rows, now);
}

/** Corrects a mistaken mark by appending a record. The original stays in the history. Allowed after the session ends. */
export function undoCovered(
	db: DatabaseSync,
	sessionId: string,
	input: { topicId: string; enrollmentId: string; reason: string },
	user: string,
	now: Date,
	today: string
): void {
	const reason = input.reason.trim() || fail('Give a reason for the correction.');
	if (reason.length > 500) fail('Reasons are limited to 500 characters.');
	const rows = [...coveredSlides(db, input.enrollmentId).values()].filter((r) => r.topicId === input.topicId && r.sessionId === sessionId);
	if (rows.length === 0) fail('Nothing in this presentation is marked covered for that topic and person.');
	append(
		db,
		rows.map((r) => ({ ...r, state: 'not_covered' as const, coveredOn: today, notes: '', reason, recordedBy: user })),
		now
	);
}

export interface TopicProgress {
	id: string;
	title: string;
	state: 'complete' | 'partial' | 'outstanding';
	/** Titles of the slides still to cover. */
	remaining: string[];
	/** The last date a slide of this topic was covered. */
	coveredOn: string | null;
	notes: string[];
	/** Completed with earlier content; the topic has changed or gone since. */
	earlierContent: boolean;
}

export interface PresentationProgress {
	/** The presentation's id: a series, or a part of one. */
	id: string;
	label: string;
	topics: TopicProgress[];
	complete: number;
}

function topicProgress(topic: ResolvedTopic, covered: Map<string, CoverageRecord>, earlier: ResolvedTopic[]): TopicProgress {
	const mine = [...covered.values()].filter((r) => r.topicId === topic.id);
	const remaining = topic.slides.filter((s) => !covered.has(s.id));
	const completedBefore = earlier.some((t) => t.id === topic.id && t.slides.every((s) => covered.has(s.id)));
	const complete = remaining.length === 0 || completedBefore;
	return {
		id: topic.id,
		title: topic.title,
		state: complete ? 'complete' : mine.length > 0 ? 'partial' : 'outstanding',
		remaining: complete ? [] : remaining.map((s) => s.title),
		coveredOn: mine.map((r) => r.coveredOn).sort().at(-1) ?? null,
		notes: mine.map((r) => r.notes).filter(Boolean),
		earlierContent: remaining.length > 0 && completedBefore
	};
}

/**
 * Which topics an enrollment has covered, for every presentation with content for its track. Each topic appears in only
 * one. Derived from the records: a topic completed with one version of the content stays complete when the wording or
 * slides change later.
 */
export function enrollmentProgress(db: DatabaseSync, topics: Topic[], enrollment: { id: string; track: Track }): PresentationProgress[] {
	const covered = coveredSlides(db, enrollment.id);
	const sessions = db
		.prepare(
			`SELECT DISTINCT s.series AS series, s.snapshot_sha256 AS snapshotSha256 FROM presentation_sessions s
			 JOIN presentation_attendance a ON a.session_id = s.id WHERE a.enrollment_id = ?`
		)
		.all(enrollment.id) as { series: Series; snapshotSha256: string }[];
	const pinned = sessions.map((s) => ({ series: s.series, topics: sessionContent(db, s) }));
	return presentationsFor(enrollment.track).flatMap((presentation) => {
		const current = resolvePresentation(topics, presentation, enrollment.track);
		const earlier = pinned.filter((p) => p.series === presentation.series).flatMap((p) => p.topics);
		const gone = new Map(
			earlier
				.filter((t) => !current.some((c) => c.id === t.id) && (presentation.topics?.includes(t.id) ?? true) && t.slides.every((s) => covered.has(s.id)))
				.map((t) => [t.id, t])
		);
		const progress = [
			...current.map((t) => topicProgress(t, covered, earlier)),
			...[...gone.values()].map((t) => ({ ...topicProgress(t, covered, []), earlierContent: true }))
		];
		if (progress.length === 0) return [];
		return [{ id: presentation.id, label: presentation.title, topics: progress, complete: progress.filter((t) => t.state === 'complete').length }];
	});
}

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { TRACKS, isTrack, type Track } from '../standards/pack.ts';

export const SERIES = {
	s1: 'Series 1: Orientation',
	s2: 'Series 2: Professional development',
	end: 'Course completion'
} as const;
export type Series = keyof typeof SERIES;
export const isSeries = (v: string): v is Series => Object.hasOwn(SERIES, v);

/**
 * Series that a track gets as several presentations, each started on its own, in this order. Any other series is one
 * presentation. List every topic of the series for that track exactly once, and keep listing one that is later removed:
 * progress still shows it to whoever covered it.
 */
const PARTS: Partial<Record<Track, Partial<Record<Series, { id: string; name: string; topics: string[] }[]>>>> = {
	idc: {
		s1: [
			{ id: 's1.getting-started', name: 'Getting started', topics: ['s1.session-zero', 's1.training-records', 's1.candidate-development'] },
			{ id: 's1.becoming-an-instructor', name: 'Becoming an instructor', topics: ['s1.professional-identity', 's1.role-boundaries', 's1.professionalism'] },
			{ id: 's1.teaching-a-class', name: 'Teaching a class', topics: ['s1.communication', 's1.class-workflow'] },
			{ id: 's1.students-and-certification', name: 'Students and certification', topics: ['s1.training-value', 's1.student-development'] }
		]
	}
};

/** What a trainer starts: a whole series, or one part of a series that is split for the track. */
export interface Presentation {
	id: string;
	series: Series;
	title: string;
	/** The title without its series, for a list that already names the series. */
	label: string;
	/** The topics of a part, in order; missing for a whole series. */
	topics?: string[];
}

/** Every presentation for a track, in order, whether or not it has content. */
export const presentationsFor = (track: Track): Presentation[] =>
	(Object.keys(SERIES) as Series[]).flatMap((series): Presentation[] => {
		const parts = PARTS[track]?.[series];
		if (!parts) return [{ id: series, series, title: SERIES[series], label: SERIES[series] }];
		return parts.map(({ id, name, topics }, i) => ({
			id,
			series,
			title: `${SERIES[series].split(':')[0]}, part ${i + 1} of ${parts.length}: ${name}`,
			label: `Part ${i + 1}: ${name}`,
			topics
		}));
	});

export interface Question {
	id: string;
	text: string;
	/** Asked only of these tracks; every track of the slide when missing. */
	tracks?: Track[];
}

export interface Note {
	text: string;
	/** Shown only for these tracks; every track of the topic when missing. */
	tracks?: Track[];
}

export interface Slide {
	id: string;
	title: string;
	tracks?: Track[];
	questions: Question[];
	presenterNotes?: Note[];
	takeaway?: string;
}

/** One bundled discussion topic. Ids are stable across versions; wording is not. */
export interface Topic {
	format: 1;
	id: string;
	version: string;
	series: Series;
	order: number;
	title: string;
	tracks: Track[];
	review: 'draft' | 'reviewed';
	presenterNotes: Note[];
	/** Shown on the topic's last slide. */
	takeaway: string;
	slides: Slide[];
}

export interface ResolvedSlide {
	id: string;
	title: string;
	/** Numbered through the topic, so a presenter can refer to them. */
	questions: { id: string; n: number; text: string }[];
	notes: string[];
	takeaways: string[];
}

/** A topic as presented to one track, after local changes. */
export interface ResolvedTopic {
	id: string;
	version: string;
	title: string;
	/** The title of the presentation, when it is one part of a series. Pinned with the content. */
	presentation?: string;
	notes: string[];
	slides: ResolvedSlide[];
}

export class ContentError extends Error {
	readonly problems: string[];
	constructor(problems: string[]) {
		super(problems.join('; '));
		this.problems = problems;
	}
}

export const ID = /^[a-z0-9][a-z0-9._-]{0,119}$/;
export const LIMITS = { title: 160, question: 500, note: 3000, takeaway: 600, list: 60 };

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const hash = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex');

/** Collects problems while reading untrusted JSON, so a file reports everything wrong with it at once. */
export class Reader {
	readonly problems: string[] = [];

	add(where: string, message: string) {
		this.problems.push(`${where}: ${message}`);
	}

	fields(v: Record<string, unknown>, allowed: readonly string[], where: string) {
		for (const key of Object.keys(v)) if (!allowed.includes(key)) this.add(where, `unknown field "${key}"`);
	}

	text(v: unknown, max: number, where: string): string {
		if (typeof v !== 'string' || !v.trim()) this.add(where, 'must be non-empty text');
		else if (v.length > max) this.add(where, `must be at most ${max} characters`);
		else return v.trim();
		return '';
	}

	id(v: unknown, where: string): string {
		if (typeof v === 'string' && ID.test(v)) return v;
		this.add(where, 'must be an id (lowercase letters, digits, . _ -)');
		return '';
	}

	list(v: unknown, where: string): unknown[] {
		if (!Array.isArray(v)) this.add(where, 'must be a list');
		else if (v.length > LIMITS.list) this.add(where, `must have at most ${LIMITS.list} entries`);
		else return v;
		return [];
	}

	tracks(v: unknown, where: string): Track[] {
		const list = this.list(v, where);
		if (list.length > 0 && list.every((t) => typeof t === 'string' && isTrack(t))) return [...new Set(list)] as Track[];
		this.add(where, `must list one or more of ${TRACKS.join(', ')}`);
		return [];
	}

	/** Notes are plain text, or `{ "text": …, "tracks": […] }` for one track only. */
	notes(v: unknown, where: string): Note[] {
		return this.list(v, where).map((n, i) => {
			const at = `${where}[${i + 1}]`;
			if (!isObject(n)) return { text: this.text(n, LIMITS.note, at) };
			this.fields(n, ['text', 'tracks'], at);
			return { text: this.text(n.text, LIMITS.note, at), ...(n.tracks === undefined ? {} : { tracks: this.tracks(n.tracks, `${at}.tracks`) }) };
		});
	}

	questions(v: unknown, where: string): Question[] {
		return this.list(v, where).map((q, i) => {
			const at = `${where}[${i + 1}]`;
			if (!isObject(q)) {
				this.add(at, 'must be an object with id and text');
				return { id: '', text: '' };
			}
			this.fields(q, ['id', 'text', 'tracks'], at);
			return {
				id: this.id(q.id, `${at}.id`),
				text: this.text(q.text, LIMITS.question, `${at}.text`),
				...(q.tracks === undefined ? {} : { tracks: this.tracks(q.tracks, `${at}.tracks`) })
			};
		});
	}

	/** The fields a bundled slide and a locally added slide share. */
	slide(v: Record<string, unknown>, where: string): Slide {
		return {
			id: this.id(v.id, `${where}.id`),
			title: this.text(v.title, LIMITS.title, `${where}.title`),
			questions: this.questions(v.questions, `${where}.questions`),
			...(v.tracks === undefined ? {} : { tracks: this.tracks(v.tracks, `${where}.tracks`) }),
			...(v.presenterNotes === undefined ? {} : { presenterNotes: this.notes(v.presenterNotes, `${where}.presenterNotes`) }),
			...(v.takeaway === undefined ? {} : { takeaway: this.text(v.takeaway, LIMITS.takeaway, `${where}.takeaway`) })
		};
	}

	unique(ids: string[], where: string) {
		const seen = new Set<string>();
		for (const id of ids) {
			if (id && seen.has(id)) this.add(where, `duplicate id ${id}`);
			seen.add(id);
		}
	}
}

export const SLIDE_FIELDS = ['id', 'title', 'tracks', 'questions', 'presenterNotes', 'takeaway'] as const;
const TOPIC_FIELDS = ['format', 'id', 'version', 'series', 'order', 'title', 'tracks', 'review', 'presenterNotes', 'takeaway', 'slides'];

export function validateTopic(raw: unknown): Topic {
	if (!isObject(raw)) throw new ContentError(['topic must be a JSON object']);
	const r = new Reader();
	r.fields(raw, TOPIC_FIELDS, 'topic');
	if (raw.format !== 1) r.add('format', 'must be 1');
	if (typeof raw.series !== 'string' || !isSeries(raw.series)) r.add('series', `must be one of ${Object.keys(SERIES).join(', ')}`);
	if (!Number.isInteger(raw.order)) r.add('order', 'must be a whole number');
	if (raw.review !== 'draft' && raw.review !== 'reviewed') r.add('review', 'must be draft or reviewed');
	const tracks = r.tracks(raw.tracks, 'tracks');
	const slides = r.list(raw.slides, 'slides').flatMap((s, i) => {
		const at = `slides[${i + 1}]`;
		if (!isObject(s)) {
			r.add(at, 'must be an object');
			return [];
		}
		r.fields(s, SLIDE_FIELDS, at);
		return [r.slide(s, at)];
	});
	if (slides.length === 0) r.add('slides', 'must have at least one slide');
	r.unique([...slides.map((s) => s.id), ...slides.flatMap((s) => s.questions.map((q) => q.id))], 'slides');
	const topic: Topic = {
		format: 1,
		id: r.id(raw.id, 'id'),
		version: r.text(raw.version, 40, 'version'),
		series: raw.series as Series,
		order: raw.order as number,
		title: r.text(raw.title, LIMITS.title, 'title'),
		tracks,
		review: raw.review as Topic['review'],
		presenterNotes: r.notes(raw.presenterNotes, 'presenterNotes'),
		takeaway: r.text(raw.takeaway, LIMITS.takeaway, 'takeaway'),
		slides
	};
	if (r.problems.length) throw new ContentError(r.problems);
	return topic;
}

export const problemsOf = (err: unknown): string[] =>
	err instanceof ContentError ? err.problems : [`not valid JSON: ${(err as Error).message}`];

const seriesOrder = Object.keys(SERIES);
const byOrder = (a: Topic, b: Topic) =>
	seriesOrder.indexOf(a.series) - seriesOrder.indexOf(b.series) || a.order - b.order || a.id.localeCompare(b.id);

/** Loads every bundled topic. Invalid files are reported, never partly used. */
export function loadTopics(dir: string): { topics: Topic[]; errors: { file: string; problems: string[] }[] } {
	const topics: Topic[] = [];
	const errors: { file: string; problems: string[] }[] = [];
	if (!existsSync(dir)) return { topics, errors: [{ file: path.basename(dir), problems: ['the presentations folder is missing'] }] };
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
		try {
			const topic = validateTopic(JSON.parse(readFileSync(path.join(dir, file), 'utf8')));
			if (topics.some((t) => t.id === topic.id)) throw new ContentError([`topic ${topic.id} is already defined`]);
			topics.push(topic);
		} catch (err) {
			errors.push({ file, problems: problemsOf(err) });
		}
	}
	return { topics: topics.sort(byOrder), errors };
}

const applies = (tracks: Track[] | undefined, track: Track) => !tracks || tracks.includes(track);
const notesFor = (notes: Note[] | undefined, track: Track) => (notes ?? []).filter((n) => applies(n.tracks, track)).map((n) => n.text);

/** The topic as one track sees it, or null when no slide applies. */
export function resolveTopic(topic: Topic, track: Track): ResolvedTopic | null {
	if (!topic.tracks.includes(track)) return null;
	const slides = topic.slides.filter((s) => applies(s.tracks, track));
	if (slides.length === 0) return null;
	let n = 0;
	return {
		id: topic.id,
		version: topic.version,
		title: topic.title,
		notes: notesFor(topic.presenterNotes, track),
		slides: slides.map((s, i) => ({
			id: s.id,
			title: s.title,
			questions: s.questions.filter((q) => applies(q.tracks, track)).map((q) => ({ id: q.id, n: ++n, text: q.text })),
			notes: notesFor(s.presenterNotes, track),
			takeaways: [s.takeaway, i === slides.length - 1 ? topic.takeaway : undefined].filter((t): t is string => !!t)
		}))
	};
}

export const resolveSeries = (topics: Topic[], series: Series, track: Track): ResolvedTopic[] =>
	topics.filter((t) => t.series === series).flatMap((t) => resolveTopic(t, track) ?? []);

/** The topics of one presentation as the track sees them, in the order they are presented. */
export function resolvePresentation(topics: Topic[], presentation: Presentation, track: Track): ResolvedTopic[] {
	const series = resolveSeries(topics, presentation.series, track);
	if (!presentation.topics) return series;
	return presentation.topics.flatMap((id) => series.filter((t) => t.id === id).map((t) => ({ ...t, presentation: presentation.title })));
}

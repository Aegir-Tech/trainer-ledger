import type { Track } from '../standards/pack.ts';
import { ContentError, LIMITS, Reader, SLIDE_FIELDS, hash, isObject, type Note, type Question, type Slide, type Topic } from './content.ts';

/** Local additions carry this prefix so a future bundled id can never collide with one. */
export const LOCAL = 'local.';

export interface SlideOverride {
	title?: string;
	hidden?: true;
	tracks?: Track[];
	/** New wording by question id; null hides the question. */
	questions?: Record<string, string | null>;
	addQuestions?: Question[];
	presenterNotes?: Note[];
	takeaway?: string;
}

/** A trainer's changes to one bundled topic. It holds only what differs. */
export interface Override {
	format: 1;
	topic: string;
	/** The bundled version these changes were written against. */
	baseVersion: string;
	title?: string;
	tracks?: Track[];
	presenterNotes?: Note[];
	takeaway?: string;
	slides?: Record<string, SlideOverride>;
	addSlides?: (Slide & { after?: string })[];
	order?: string[];
}

export const OVERRIDE_FIELDS = ['$schema', 'format', 'topic', 'baseVersion', 'title', 'tracks', 'presenterNotes', 'takeaway', 'slides', 'addSlides', 'order'];
export const SLIDE_OVERRIDE_FIELDS = ['title', 'hidden', 'tracks', 'questions', 'addQuestions', 'presenterNotes', 'takeaway'];

const local = (r: Reader, id: string, where: string) => {
	if (id && !id.startsWith(LOCAL)) r.add(where, `an added id must start with "${LOCAL}"`);
};

function slideOverride(r: Reader, v: unknown, where: string): SlideOverride {
	if (!isObject(v)) {
		r.add(where, 'must be an object');
		return {};
	}
	r.fields(v, SLIDE_OVERRIDE_FIELDS, where);
	const out: SlideOverride = {};
	if (v.title !== undefined) out.title = r.text(v.title, LIMITS.title, `${where}.title`);
	if (v.hidden !== undefined) {
		if (typeof v.hidden !== 'boolean') r.add(`${where}.hidden`, 'must be true or false');
		else if (v.hidden) out.hidden = true;
	}
	if (v.tracks !== undefined) out.tracks = r.tracks(v.tracks, `${where}.tracks`);
	if (v.questions !== undefined) {
		if (!isObject(v.questions)) r.add(`${where}.questions`, 'must map question ids to new text, or to null to hide');
		else
			out.questions = Object.fromEntries(
				Object.entries(v.questions).map(([id, t]) => [r.id(id, `${where}.questions key "${id}"`), t === null ? null : r.text(t, LIMITS.question, `${where}.questions.${id}`)])
			);
	}
	if (v.addQuestions !== undefined) {
		out.addQuestions = r.questions(v.addQuestions, `${where}.addQuestions`);
		for (const q of out.addQuestions) local(r, q.id, `${where}.addQuestions`);
	}
	if (v.presenterNotes !== undefined) out.presenterNotes = r.notes(v.presenterNotes, `${where}.presenterNotes`);
	if (v.takeaway !== undefined) out.takeaway = r.text(v.takeaway, LIMITS.takeaway, `${where}.takeaway`);
	return out;
}

/**
 * Checks an override file. Ids that do not exist are an error when it was written against the current
 * version (a typo); against another version they are kept and reported as orphaned by `customizations`.
 */
export function validateOverride(raw: unknown, topics: Topic[]): Override {
	if (!isObject(raw)) throw new ContentError(['the file must hold a JSON object']);
	const r = new Reader();
	r.fields(raw, OVERRIDE_FIELDS, 'file');
	if (raw.format !== 1) r.add('format', 'must be 1');
	const o: Override = { format: 1, topic: r.id(raw.topic, 'topic'), baseVersion: r.text(raw.baseVersion, 40, 'baseVersion') };
	if (raw.title !== undefined) o.title = r.text(raw.title, LIMITS.title, 'title');
	if (raw.tracks !== undefined) o.tracks = r.tracks(raw.tracks, 'tracks');
	if (raw.presenterNotes !== undefined) o.presenterNotes = r.notes(raw.presenterNotes, 'presenterNotes');
	if (raw.takeaway !== undefined) o.takeaway = r.text(raw.takeaway, LIMITS.takeaway, 'takeaway');
	if (raw.slides !== undefined) {
		if (!isObject(raw.slides)) r.add('slides', 'must map slide ids to changes');
		else o.slides = Object.fromEntries(Object.entries(raw.slides).map(([id, s]) => [r.id(id, `slides key "${id}"`), slideOverride(r, s, `slides.${id}`)]));
	}
	if (raw.addSlides !== undefined) {
		o.addSlides = r.list(raw.addSlides, 'addSlides').flatMap((s, i) => {
			const at = `addSlides[${i + 1}]`;
			if (!isObject(s)) {
				r.add(at, 'must be an object');
				return [];
			}
			r.fields(s, [...SLIDE_FIELDS, 'after'], at);
			const slide = r.slide(s, at);
			for (const id of [slide.id, ...slide.questions.map((q) => q.id)]) local(r, id, at);
			return [{ ...slide, ...(s.after === undefined ? {} : { after: r.id(s.after, `${at}.after`) }) }];
		});
	}
	if (raw.order !== undefined) {
		o.order = r.list(raw.order, 'order').map((id, i) => r.id(id, `order[${i + 1}]`));
		r.unique(o.order, 'order');
	}

	const added = [
		...(o.addSlides ?? []).flatMap((s) => [s.id, ...s.questions.map((q) => q.id)]),
		...Object.values(o.slides ?? {}).flatMap((s) => (s.addQuestions ?? []).map((q) => q.id))
	];
	r.unique(added, 'added ids');

	const topic = topics.find((t) => t.id === o.topic);
	if (topic && topic.version === o.baseVersion) {
		const known = new Set([...topic.slides.map((s) => s.id), ...(o.addSlides ?? []).map((s) => s.id)]);
		for (const [id, s] of Object.entries(o.slides ?? {})) {
			const base = topic.slides.find((b) => b.id === id);
			if (!base) r.add(`slides.${id}`, 'no such slide in this topic');
			else for (const q of Object.keys(s.questions ?? {})) if (!base.questions.some((b) => b.id === q)) r.add(`slides.${id}.questions.${q}`, 'no such question on this slide');
		}
		for (const s of o.addSlides ?? []) if (s.after && !known.has(s.after)) r.add(`addSlides ${s.id}`, `no such slide to place it after: ${s.after}`);
		for (const id of o.order ?? []) if (!known.has(id)) r.add('order', `no such slide: ${id}`);
	}
	if (r.problems.length) throw new ContentError(r.problems);
	return o;
}

/** Inserts each missing id after the closest earlier neighbour that is present, so nothing silently disappears. */
function completeOrder(wanted: string[], natural: string[]): string[] {
	const out = wanted.filter((id) => natural.includes(id));
	natural.forEach((id, i) => {
		if (out.includes(id)) return;
		const before = natural.slice(0, i).reverse().find((p) => out.includes(p));
		out.splice(before === undefined ? 0 : out.indexOf(before) + 1, 0, id);
	});
	return out;
}

/** The bundled topic with the trainer's changes applied. Orphaned changes have no effect. */
export function applyOverride(topic: Topic, o: Override): Topic {
	const slides: Slide[] = [];
	for (const base of topic.slides) {
		const c = o.slides?.[base.id] ?? {};
		if (c.hidden) continue;
		slides.push({
			...base,
			title: c.title ?? base.title,
			questions: [
				...base.questions.flatMap((q) => {
					const text = c.questions?.[q.id];
					return text === null ? [] : [{ ...q, text: text ?? q.text }];
				}),
				...(c.addQuestions ?? [])
			],
			...(c.tracks ? { tracks: c.tracks } : {}),
			...(c.presenterNotes ? { presenterNotes: c.presenterNotes } : {}),
			...(c.takeaway ? { takeaway: c.takeaway } : {})
		});
	}
	for (const { after, ...slide } of o.addSlides ?? []) {
		const at = after ? slides.findIndex((s) => s.id === after) : -1;
		if (at === -1) slides.push(slide);
		else slides.splice(at + 1, 0, slide);
	}
	const natural = slides.map((s) => s.id);
	const order = o.order ? completeOrder(o.order, natural) : natural;
	return {
		...topic,
		title: o.title ?? topic.title,
		tracks: o.tracks ?? topic.tracks,
		presenterNotes: o.presenterNotes ?? topic.presenterNotes,
		takeaway: o.takeaway ?? topic.takeaway,
		slides: order.map((id) => slides.find((s) => s.id === id)!)
	};
}

export type CustomizationState = 'current' | 'changed' | 'unknown_base' | 'orphaned' | 'added';

export interface Customization {
	/** Identifies the changed field, e.g. `slides/<slide id>/questions/<question id>`. */
	path: string;
	label: string;
	slideId: string | null;
	custom: string;
	/** The bundled text now, and as it was in the version the change was written against. */
	current: string | null;
	original: string | null;
	/** Hash of the current bundled text, for recording that the trainer reviewed it. */
	currentHash: string;
	state: CustomizationState;
}

/** The tracks are part of the text, so that narrowing them counts as a change. */
const trackText = (v: Note | Question) => (v.tracks ? `[${v.tracks.join(', ')}] ` : '') + v.text;
const notesText = (notes: Note[] | undefined) => (notes ?? []).map(trackText).join('\n');
const slideText = (s: Slide) => [s.title, ...s.questions.map(trackText)].join('\n');

/** The bundled text at a path, or null when the slide or question does not exist. */
function defaultAt(topic: Topic | undefined, path: string[]): string | null {
	if (!topic) return null;
	const [head, slideId, field, questionId] = path;
	if (head !== 'slides') {
		if (head === 'title') return topic.title;
		if (head === 'takeaway') return topic.takeaway;
		if (head === 'tracks') return topic.tracks.join(', ');
		if (head === 'order') return topic.slides.map((s) => s.id).join('\n');
		return notesText(topic.presenterNotes);
	}
	const slide = topic.slides.find((s) => s.id === slideId);
	if (!slide) return null;
	if (field === 'title') return slide.title;
	if (field === 'takeaway') return slide.takeaway ?? '';
	if (field === 'tracks') return (slide.tracks ?? topic.tracks).join(', ');
	if (field === 'presenterNotes') return notesText(slide.presenterNotes);
	if (field === 'questions') {
		const question = slide.questions.find((q) => q.id === questionId);
		return question ? trackText(question) : null;
	}
	return slideText(slide);
}

/** Every change in an override, and whether the bundled text under it moved since it was written. */
export function customizations(o: Override, current: Topic | undefined, base: Topic | undefined, acknowledged: (path: string, hash: string) => boolean): Customization[] {
	const out: Customization[] = [];
	const add = (path: string[], label: string, custom: string, kind: 'change' | 'addition' = 'change') => {
		const slideId = path[0] === 'slides' ? path[1] : null;
		const now = defaultAt(current, path);
		const original = defaultAt(base, path);
		const currentHash = hash(now ?? '');
		const key = path.join('/');
		let state: CustomizationState;
		if (now === null) state = 'orphaned';
		else if (kind === 'addition') state = 'added';
		else if (acknowledged(key, currentHash)) state = 'current';
		else if (!base) state = 'unknown_base';
		else state = original === now ? 'current' : 'changed';
		out.push({ path: key, label, slideId, custom, current: kind === 'addition' ? null : now, original: kind === 'addition' ? null : original, currentHash, state });
	};
	if (o.title !== undefined) add(['title'], 'Topic title', o.title);
	if (o.tracks) add(['tracks'], 'Topic tracks', o.tracks.join(', '));
	if (o.presenterNotes) add(['presenterNotes'], 'Topic notes', notesText(o.presenterNotes));
	if (o.takeaway !== undefined) add(['takeaway'], 'Takeaway', o.takeaway);
	for (const [id, s] of Object.entries(o.slides ?? {})) {
		if (s.hidden) add(['slides', id, 'hidden'], 'Slide hidden', 'Hidden');
		if (s.title !== undefined) add(['slides', id, 'title'], 'Slide title', s.title);
		if (s.tracks) add(['slides', id, 'tracks'], 'Slide tracks', s.tracks.join(', '));
		for (const [q, text] of Object.entries(s.questions ?? {})) add(['slides', id, 'questions', q], 'Question', text ?? 'Hidden');
		if (s.addQuestions?.length) add(['slides', id, 'addQuestions'], 'Added questions', s.addQuestions.map(trackText).join('\n'), 'addition');
		if (s.presenterNotes) add(['slides', id, 'presenterNotes'], 'Slide notes', notesText(s.presenterNotes));
		if (s.takeaway !== undefined) add(['slides', id, 'takeaway'], 'Slide takeaway', s.takeaway);
	}
	for (const s of o.addSlides ?? []) add(['addSlides', s.id], 'Added slide', slideText(s), 'addition');
	if (o.order) add(['order'], 'Slide order', o.order.join('\n'));
	return out;
}

/** The override without one change (`slides/<id>` drops every change to that slide), or null when nothing is left. */
export function withoutChange(o: Override, path: string): Override | null {
	const next = structuredClone(o);
	const [head, id, field, question] = path.split('/');
	if (head === 'slides') {
		const slide = next.slides?.[id];
		if (!slide) return next;
		if (field === 'questions' && question) delete slide.questions?.[question];
		else if (field) delete slide[field as keyof SlideOverride];
		if (slide.questions && Object.keys(slide.questions).length === 0) delete slide.questions;
		if (!field || Object.keys(slide).length === 0) delete next.slides![id];
		if (Object.keys(next.slides!).length === 0) delete next.slides;
	} else if (head === 'addSlides') {
		next.addSlides = next.addSlides?.filter((s) => s.id !== id).map((s) => (s.after === id ? { ...s, after: undefined } : s));
		if (!next.addSlides?.length) delete next.addSlides;
		next.order = next.order?.filter((s) => s !== id);
		if (!next.order?.length) delete next.order;
	} else if (['title', 'tracks', 'presenterNotes', 'takeaway', 'order'].includes(head)) {
		delete next[head as 'title'];
	}
	const { format: _f, topic: _t, baseVersion: _b, ...changes } = next;
	return Object.keys(changes).length ? next : null;
}

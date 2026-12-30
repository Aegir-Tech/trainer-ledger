import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../testing/fixtures.ts';
import { world } from '../testing/world.ts';
import { loadTopics, type Topic } from './content.ts';
import { checkOverrides, ensureCustomContent, keepCustomization, loadCustomContent, useDefault } from './custom.ts';

const { topics } = loadTopics(path.join(process.cwd(), 'content', 'presentations'));
const template = path.join(process.cwd(), 'content', 'custom-content-template');
const topic = topics.find((t) => t.id === 's1.training-value')!;
const slide = topic.slides[0].id;
const now = new Date('2026-12-30T15:00:00Z');
const base = { format: 1, topic: topic.id, baseVersion: topic.version };

let db: DatabaseSync;
let dir: string;
let cleanup: () => void;
beforeEach(() => {
	({ dir, cleanup } = tempDir());
	db = world().db;
	ensureCustomContent(template, dir);
});
afterEach(() => cleanup());

const file = (name = 'a.json') => path.join(dir, 'overrides', name);
const write = (extra: object | string, name = 'a.json') => writeFileSync(file(name), typeof extra === 'string' ? extra : JSON.stringify({ ...base, ...extra }));
const load = (t = topics) => loadCustomContent(db, t, dir, now);
const title = (content: { topics: Topic[] }) => content.topics.find((t) => t.id === topic.id)!.title;

it('creates the folder once and never overwrites the trainer\'s files', () => {
	expect(readdirSync(dir).sort()).toEqual(['AGENTS.md', 'README.md', 'examples', 'overrides', 'schema.json']);
	writeFileSync(path.join(dir, 'README.md'), 'mine');
	ensureCustomContent(template, dir);
	expect(readFileSync(path.join(dir, 'README.md'), 'utf8')).toBe('mine');
});

describe('loadCustomContent', () => {
	it('applies a valid file and leaves other topics alone', () => {
		write({ title: 'Mine' });
		const content = load();
		expect(title(content)).toBe('Mine');
		expect(content.files[0]).toMatchObject({ name: 'a.json', topicId: topic.id, problems: [], usingLastValid: false });
		expect(content.topics.filter((t, i) => t !== topics[i])).toHaveLength(1);
	});

	it('keeps using the last valid copy while a file is broken, across restarts', () => {
		write({ title: 'Mine' });
		load();
		write('{ "format": 1,');
		const content = load();
		expect(title(content)).toBe('Mine');
		expect(content.files[0].usingLastValid).toBe(true);
		expect(content.files[0].problems[0]).toContain('not valid JSON');
		expect(title(load())).toBe('Mine');
	});

	it('uses the default when a file was never valid', () => {
		write({ titel: 'Mine' });
		const content = load();
		expect(title(content)).toBe(topic.title);
		expect(content.files[0]).toMatchObject({ topicId: null, usingLastValid: false });
	});

	it('returns to the default when the file is deleted, even after it was broken', () => {
		write({ title: 'Mine' });
		load();
		rmSync(file());
		expect(title(load())).toBe(topic.title);
		write('{');
		expect(title(load())).toBe(topic.title);
	});

	it('allows one file per topic', () => {
		write({ title: 'First' });
		write({ title: 'Second' }, 'b.json');
		const content = load();
		expect(title(content)).toBe('First');
		expect(content.files[1].problems[0]).toContain('already customized by a.json');
	});

	it('rejects an added slide id another file already uses', () => {
		const other = topics.find((t) => t.id === 's2.equipment')!;
		const addSlides = [{ id: 'local.s', title: 'S', questions: [] }];
		write({ addSlides });
		write({ topic: other.id, baseVersion: other.version, addSlides }, 'b.json');
		expect(load().files[1].problems[0]).toBe('added slide id local.s is already used in a.json');
	});

	it('keeps every valid copy when the folder or a file cannot be read', () => {
		write({ title: 'Mine' });
		load();
		chmodSync(file(), 0);
		expect(load().files[0].problems[0]).toContain('could not be read');
		chmodSync(file(), 0o600);
		rmSync(path.join(dir, 'overrides'), { recursive: true });
		writeFileSync(path.join(dir, 'overrides'), 'not a folder');
		const content = load();
		expect(title(content)).toBe('Mine');
		expect(content.files.map((f) => [f.name, f.usingLastValid])).toEqual([['a.json', true], ['overrides', false]]);
	});

	it('reports links, folders and odd names without reading them', () => {
		symlinkSync('/etc/hosts', file('link.json'));
		mkdirSync(file('folder.json'));
		writeFileSync(file('notes.txt'), 'x');
		writeFileSync(file('big.json'), ' '.repeat(513 * 1024));
		writeFileSync(file('.DS_Store'), 'x');
		expect(checkOverrides(dir, topics).map((c) => [c.name, c.problems[0]])).toEqual([
			['big.json', 'is larger than 512 KB'],
			['folder.json', 'is not a regular file'],
			['link.json', 'is not a regular file'],
			['notes.txt', 'the name must use letters, digits, . _ - and end in .json']
		]);
		expect(checkOverrides(path.join(dir, 'missing'), topics)).toEqual([]);
	});
});

describe('a changed default', () => {
	const newer = topics.map((t) => (t.id === topic.id ? { ...structuredClone(t), version: '1.1.0', title: 'New default' } : t));
	const change = (content = load(newer)) => content.files[0].customizations.find((c) => c.path === 'title')!;

	beforeEach(() => {
		write({ title: 'Mine', slides: { [slide]: { title: 'Slide' } } });
		load();
	});

	it('is flagged while the trainer\'s wording stays in use', () => {
		expect(title(load(newer))).toBe('Mine');
		expect(change()).toMatchObject({ state: 'changed', original: topic.title, current: 'New default', custom: 'Mine' });
	});

	it('is settled by keeping the custom wording, until the default changes again', () => {
		const content = load(newer);
		keepCustomization(db, content, 'a.json', 'title', change(content).currentHash, 't', now);
		expect(change().state).toBe('current');
		const newest = newer.map((t) => (t.id === topic.id ? { ...t, version: '1.2.0', title: 'Newer default' } : t));
		expect(change(load(newest)).state).toBe('changed');
	});

	it('refuses to keep against a default the trainer has not seen', () => {
		expect(() => keepCustomization(db, load(newer), 'a.json', 'title', 'stale', 't', now)).toThrow('changed again');
		expect(() => keepCustomization(db, load(newer), 'a.json', 'takeaway', 'x', 't', now)).toThrow('not found');
	});

	it('is settled by using the default, which keeps a copy of the old file', () => {
		useDefault(newer, dir, 'a.json', 'title', now);
		expect(title(load(newer))).toBe('New default');
		expect(JSON.parse(readFileSync(file(), 'utf8'))).toEqual({ $schema: '../schema.json', ...base, slides: { [slide]: { title: 'Slide' } } });
		const [copy] = readdirSync(path.join(dir, 'previous'));
		expect(JSON.parse(readFileSync(path.join(dir, 'previous', copy), 'utf8')).title).toBe('Mine');
	});

	it('removes the file when the last change goes, and will not rewrite a broken file', () => {
		useDefault(newer, dir, 'a.json', 'title', now);
		useDefault(newer, dir, 'a.json', `slides/${slide}`, now);
		expect(existsSync(file())).toBe(false);
		expect(() => useDefault(newer, dir, 'a.json', 'title', now)).toThrow('not found');
		write({ title: 'Mine' });
		expect(() => useDefault(newer, dir, 'a.json', 'takeaway', now)).toThrow('change was not found');
		write('{');
		expect(() => useDefault(newer, dir, 'a.json', 'title', now)).toThrow('Fix a.json');
	});

	it('is caught even when the version was not raised', () => {
		const silent = topics.map((t) => (t.id === topic.id ? { ...t, title: 'Quiet change' } : t));
		expect(change(load(silent)).state).toBe('changed');
	});
});

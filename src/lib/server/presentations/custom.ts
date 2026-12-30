import { randomUUID } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { ContentError, hash, problemsOf, type Topic } from './content.ts';
import { applyOverride, customizations, validateOverride, withoutChange, type Customization, type Override } from './overrides.ts';

export const OVERRIDES = 'overrides';
const PREVIOUS = 'previous';
const MAX_FILE_BYTES = 512 * 1024;
export const OVERRIDE_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.json$/;

/** Creates the trainer's custom-content folder from the bundled template. Files already there are never touched. */
export function ensureCustomContent(templateDir: string, customDir: string): void {
	mkdirSync(path.join(customDir, OVERRIDES), { recursive: true, mode: 0o700 });
	if (existsSync(templateDir)) cpSync(templateDir, customDir, { recursive: true, force: false, errorOnExist: false });
}

export interface OverrideFile {
	name: string;
	bytes: Buffer | null;
	problem?: string;
}

/** Every entry in the overrides folder. Links, folders and oddly named files are reported, never followed. */
export function readOverrideFiles(customDir: string): OverrideFile[] {
	const dir = path.join(customDir, OVERRIDES);
	if (!existsSync(dir)) return [];
	return readdirSync(dir)
		.filter((name) => !name.startsWith('.'))
		.sort()
		.map((name) => {
			const file = path.join(dir, name);
			const stat = lstatSync(file);
			if (!stat.isFile()) return { name, bytes: null, problem: 'is not a regular file' };
			if (!OVERRIDE_FILE.test(name)) return { name, bytes: null, problem: 'the name must use letters, digits, . _ - and end in .json' };
			if (stat.size > MAX_FILE_BYTES) return { name, bytes: null, problem: 'is larger than 512 KB' };
			try {
				return { name, bytes: readFileSync(file) };
			} catch (err) {
				return { name, bytes: null, problem: `could not be read (${(err as NodeJS.ErrnoException).code})` };
			}
		});
}

export interface CheckedFile {
	name: string;
	override: Override | null;
	problems: string[];
}

/** Validates every override file against the bundled topics. Used by the app and by `npm run content:check`. */
export function checkOverrides(customDir: string, topics: Topic[]): CheckedFile[] {
	const owner = new Map<string, string>();
	const added = new Map<string, string>();
	return readOverrideFiles(customDir).map(({ name, bytes, problem }) => {
		if (!bytes) return { name, override: null, problems: [problem!] };
		try {
			const override = validateOverride(JSON.parse(bytes.toString('utf8')), topics);
			const other = owner.get(override.topic);
			if (other) throw new ContentError([`topic ${override.topic} is already customized by ${other}; keep one file per topic`]);
			// Coverage is recorded by slide id, so two topics must not share one.
			const clash = (override.addSlides ?? []).find((s) => added.has(s.id));
			if (clash) throw new ContentError([`added slide id ${clash.id} is already used in ${added.get(clash.id)}`]);
			owner.set(override.topic, name);
			for (const s of override.addSlides ?? []) added.set(s.id, name);
			return { name, override, problems: [] };
		} catch (err) {
			return { name, override: null, problems: problemsOf(err) };
		}
	});
}

export interface FileReport {
	name: string;
	topicId: string | null;
	problems: string[];
	/** The file is invalid, so its last valid copy is in use. */
	usingLastValid: boolean;
	customizations: Customization[];
}

export interface PresentationContent {
	/** Bundled topics with the trainer's changes applied. */
	topics: Topic[];
	files: FileReport[];
}

/** Remembers each bundled topic version, so a later version can be compared with what the trainer customized. */
function archive(db: DatabaseSync, topics: Topic[], now: Date) {
	const put = db.prepare('INSERT OR IGNORE INTO content_versions (topic_id, version, sha256, json, first_seen_at) VALUES (?, ?, ?, ?, ?)');
	for (const t of topics) {
		const json = JSON.stringify(t);
		put.run(t.id, t.version, hash(json), json, now.toISOString());
	}
}

function archived(db: DatabaseSync, topicId: string, version: string): Topic | undefined {
	const row = db.prepare('SELECT json FROM content_versions WHERE topic_id = ? AND version = ? ORDER BY id LIMIT 1').get(topicId, version) as { json: string } | undefined;
	return row && (JSON.parse(row.json) as Topic);
}

/**
 * Reads the custom-content folder and applies it to the bundled topics. A valid file is remembered; an invalid one
 * is reported and its last valid copy stays in use. A deleted file returns its topic to the default. A folder that
 * cannot be read counts as every file being invalid, not deleted.
 */
export function loadCustomContent(db: DatabaseSync, topics: Topic[], customDir: string, now: Date): PresentationContent {
	let checked: CheckedFile[];
	try {
		checked = checkOverrides(customDir, topics);
	} catch (err) {
		const problems = [`the overrides folder could not be read: ${(err as Error).message}`];
		const known = db.prepare('SELECT file FROM content_overrides ORDER BY file').all() as { file: string }[];
		checked = [...known.map(({ file }) => ({ name: file, override: null, problems })), { name: OVERRIDES, override: null, problems }];
	}
	db.exec('BEGIN IMMEDIATE');
	try {
		archive(db, topics, now);
		const names = new Set(checked.map((c) => c.name));
		for (const { file } of db.prepare('SELECT file FROM content_overrides').all() as { file: string }[]) {
			if (!names.has(file)) db.prepare('DELETE FROM content_overrides WHERE file = ?').run(file);
		}
		const keep = db.prepare(
			`INSERT INTO content_overrides (file, json, accepted_at) VALUES (?, ?, ?)
			 ON CONFLICT (file) DO UPDATE SET json = excluded.json, accepted_at = excluded.accepted_at WHERE json <> excluded.json`
		);
		for (const c of checked) if (c.override) keep.run(c.name, JSON.stringify(c.override), now.toISOString());
		db.exec('COMMIT');
	} catch (err) {
		db.exec('ROLLBACK');
		throw err;
	}

	const active = new Map<string, Override>();
	for (const c of checked) if (c.override) active.set(c.override.topic, c.override);
	const acknowledged = db.prepare('SELECT 1 FROM content_acknowledgements WHERE topic_id = ? AND path = ? AND default_sha256 = ?');
	const files = checked.map((c): FileReport => {
		let override = c.override;
		if (!override) {
			const last = db.prepare('SELECT json FROM content_overrides WHERE file = ?').get(c.name) as { json: string } | undefined;
			const parsed = last && (JSON.parse(last.json) as Override);
			if (parsed && !active.has(parsed.topic)) {
				override = parsed;
				active.set(parsed.topic, parsed);
			}
		}
		const o = override;
		return {
			name: c.name,
			topicId: o?.topic ?? null,
			problems: c.problems,
			usingLastValid: !c.override && o !== null,
			customizations: o
				? customizations(
						o,
						topics.find((t) => t.id === o.topic),
						archived(db, o.topic, o.baseVersion),
						(p, h) => acknowledged.get(o.topic, p, h) !== undefined
					)
				: []
		};
	});
	return { topics: topics.map((t) => (active.has(t.id) ? applyOverride(t, active.get(t.id)!) : t)), files };
}

/** A problem with the request the user can fix; its message is safe to show. */
export class CustomContentError extends Error {}

/** Records that the trainer saw the current default and keeps their own wording. */
export function keepCustomization(db: DatabaseSync, content: PresentationContent, name: string, changePath: string, currentHash: string, user: string, now: Date): void {
	const file = content.files.find((f) => f.name === name);
	const change = file?.customizations.find((c) => c.path === changePath);
	if (!file?.topicId || !change) throw new CustomContentError('That change was not found. Reload the content and try again.');
	if (change.currentHash !== currentHash) throw new CustomContentError('The default changed again. Review it before keeping yours.');
	db.prepare('INSERT OR IGNORE INTO content_acknowledgements (topic_id, path, default_sha256, acknowledged_at, acknowledged_by) VALUES (?, ?, ?, ?, ?)').run(
		file.topicId,
		changePath,
		currentHash,
		now.toISOString(),
		user
	);
}

/** Removes one change from its file, returning that field to the default. The file as it was is copied to `previous/`. */
export function useDefault(topics: Topic[], customDir: string, name: string, changePath: string, now: Date): void {
	const checked = checkOverrides(customDir, topics).find((c) => c.name === name);
	if (!checked) throw new CustomContentError('That file was not found. Reload the content and try again.');
	if (!checked.override) throw new CustomContentError(`Fix ${name} before changing it here.`);
	const file = path.join(customDir, OVERRIDES, name);
	const next = withoutChange(checked.override, changePath);
	if (JSON.stringify(next) === JSON.stringify(checked.override)) throw new CustomContentError('That change was not found. Reload the content and try again.');
	const previous = path.join(customDir, PREVIOUS);
	mkdirSync(previous, { recursive: true, mode: 0o700 });
	const stamp = now.toISOString().replace(/[:.]/g, '');
	copyFileSync(file, path.join(previous, `${name.replace(/\.json$/, '')}-${stamp}-${randomUUID().slice(0, 8)}.json`));
	if (!next) {
		rmSync(file);
		return;
	}
	const tmp = path.join(customDir, OVERRIDES, `.${randomUUID()}.tmp`);
	writeFileSync(tmp, JSON.stringify({ $schema: '../schema.json', ...next }, null, '\t') + '\n', { mode: 0o600 });
	renameSync(tmp, file);
}

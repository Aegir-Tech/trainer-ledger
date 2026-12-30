import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { DatabaseSync } from 'node:sqlite';
import { isTrack, type Track } from '../standards/pack.ts';

export interface BringItem {
	id: string;
	label: string;
	tracks: Track[];
}

export interface BringList {
	items: BringItem[];
}

const COURSE: Record<Track, string> = { dmc: 'Divemaster course', idc: 'Instructor Development Course', iec: 'Instructor Evaluation Course' };

/** Loads the trainer's Session 0 bring list (local content, not agency rules). */
export function loadBringList(file: string): BringList {
	const raw = JSON.parse(readFileSync(file, 'utf8'));
	const valid =
		raw?.format === 1 &&
		Array.isArray(raw.items) &&
		raw.items.every(
			(i: BringItem) =>
				typeof i?.id === 'string' &&
				typeof i.label === 'string' &&
				i.label.length > 0 &&
				Array.isArray(i.tracks) &&
				i.tracks.length > 0 &&
				i.tracks.every((t) => isTrack(t))
		);
	if (!valid) throw new Error(`Invalid Session 0 bring list in ${file}`);
	return { items: raw.items.map((i: BringItem) => ({ id: i.id, label: i.label, tracks: i.tracks })) };
}

export const itemsFor = (list: BringList, track: Track) => list.items.filter((i) => i.tracks.includes(track));

/** A message the trainer copies and sends themselves. */
export function bringListMessage(candidate: { fullName: string; track: Track }, items: BringItem[], trainerName: string): string {
	const first = candidate.fullName.trim().split(/\s+/)[0];
	const lines = [
		`Hi ${first},`,
		'',
		`For Session 0 of your ${COURSE[candidate.track]}, please bring:`,
		...items.map((i) => `- ${i.label}`),
		'',
		'See you there.'
	];
	if (trainerName.trim()) lines.push(trainerName.trim());
	return lines.join('\n');
}

/** Records that the list was sent. This is "communicated" only: nothing is marked received or verified. */
export function markCommunicated(db: DatabaseSync, enrollmentId: string, items: BringItem[], user: string, now: Date): void {
	db.prepare('INSERT INTO bring_list_messages (id, enrollment_id, communicated_at, communicated_by, items_json) VALUES (?, ?, ?, ?, ?)').run(
		randomUUID(),
		enrollmentId,
		now.toISOString(),
		user,
		JSON.stringify(items.map((i) => i.label))
	);
}

export function communications(db: DatabaseSync, enrollmentId: string): { communicatedAt: string; communicatedBy: string; items: string[] }[] {
	const rows = db
		.prepare('SELECT communicated_at, communicated_by, items_json FROM bring_list_messages WHERE enrollment_id = ? ORDER BY communicated_at DESC, rowid DESC')
		.all(enrollmentId) as { communicated_at: string; communicated_by: string; items_json: string }[];
	return rows.map((r) => ({ communicatedAt: r.communicated_at, communicatedBy: r.communicated_by, items: JSON.parse(r.items_json) }));
}

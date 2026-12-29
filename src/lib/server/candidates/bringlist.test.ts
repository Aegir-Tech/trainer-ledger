import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { world } from '../testing/world.ts';
import { createCandidate } from './candidates.ts';
import { bringListMessage, communications, itemsFor, loadBringList, markCommunicated } from './bringlist.ts';

const list = loadBringList(path.join(process.cwd(), 'content', 'defaults', 'session0-bring-list.json'));
const now = new Date('2026-12-29T15:00:00Z');

describe('bring list', () => {
	it('gives each track the shared items plus its own', () => {
		const dmc = itemsFor(list, 'dmc').map((i) => i.id);
		const idc = itemsFor(list, 'idc').map((i) => i.id);
		expect(dmc).toContain('all.medical');
		expect(dmc).toContain('dmc.slates');
		expect(dmc).not.toContain('idc.standards');
		expect(idc).toContain('idc.standards');
	});

	it('writes a level-specific message using the first name and trainer name', () => {
		const text = bringListMessage({ fullName: 'Alex Diver', track: 'dmc' }, itemsFor(list, 'dmc'), 'Pat');
		expect(text).toMatch(/^Hi Alex,/);
		expect(text).toContain('Divemaster course');
		expect(text).toContain('- DM slates');
		expect(text.trim().endsWith('Pat')).toBe(true);
		expect(bringListMessage({ fullName: 'Ben', track: 'idc' }, itemsFor(list, 'idc'), '')).toContain('Instructor Development Course');
	});

	it('records when the list was communicated, without marking anything received', () => {
		const { db, pack } = world();
		const c = createCandidate(db, pack, { fullName: 'A', email: '', phone: '', memberNumber: '', track: 'dmc', notes: '' }, 't', now);
		markCommunicated(db, c.id, itemsFor(list, 'dmc'), 'trainer', now);
		const sent = communications(db, c.id);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ communicatedAt: '2026-12-29T15:00:00.000Z', communicatedBy: 'trainer' });
		expect(sent[0].items).toContain('DM slates');
		expect(db.prepare('SELECT COUNT(*) AS n FROM verifications').get()).toEqual({ n: 0 });
	});

	it('rejects a malformed list file', () => {
		expect(() => loadBringList(path.join(process.cwd(), 'package.json'))).toThrow(/bring list/);
	});
});

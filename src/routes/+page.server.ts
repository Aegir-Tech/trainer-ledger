import { app, findPack } from '#lib/server/context.ts';
import { listBackups } from '#lib/server/backup/backup.ts';
import { listCandidates } from '#lib/server/candidates/candidates.ts';
import { candidateView } from '#lib/server/candidates/view.ts';
import { listDocuments } from '#lib/server/documents/store.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { db, backupRoot } = app();
	const active = [...listCandidates(db, { status: 'preparing' }), ...listCandidates(db, { status: 'in_training' })];
	const attention = active
		.map((c) => {
			const view = candidateView(db, c, findPack);
			if (!('summary' in view)) return { id: c.id, name: c.fullName, track: TRACK_LABELS[c.track], missingPack: true, items: [], outstanding: 0, awaiting: 0 };
			const s = view.summary;
			return {
				id: c.id,
				name: c.fullName,
				track: TRACK_LABELS[c.track],
				missingPack: false,
				items: [...s.expired, ...s.expiring].map((r) => ({ id: r.id, label: r.label, state: r.state, detail: r.detail })),
				outstanding: s.outstanding,
				awaiting: s.awaitingVerification.length
			};
		})
		.filter((a) => a.missingPack || a.items.length || a.outstanding || a.awaiting)
		.sort((a, b) => b.items.length - a.items.length || a.name.localeCompare(b.name));
	return {
		attention,
		activeCount: active.length,
		documentCount: listDocuments(db).length,
		lastBackup: listBackups(backupRoot)[0]?.createdAt ?? null
	};
};

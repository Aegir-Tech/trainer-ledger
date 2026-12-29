import { app, findPack } from '#lib/server/context.ts';
import { CANDIDATE_STATUSES, listCandidates } from '#lib/server/candidates/candidates.ts';
import { candidateView } from '#lib/server/candidates/view.ts';
import { TRACK_LABELS } from '#lib/server/standards/pack.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const { db } = app();
	const filter = {
		q: url.searchParams.get('q') ?? '',
		track: url.searchParams.get('track') ?? '',
		status: url.searchParams.get('status') ?? '',
		attention: url.searchParams.has('attention')
	};
	const rows = listCandidates(db, filter).map((c) => {
		const view = candidateView(db, c, findPack);
		const s = 'summary' in view ? view.summary : null;
		return {
			id: c.id,
			name: c.fullName,
			email: c.email,
			track: TRACK_LABELS[c.track],
			status: CANDIDATE_STATUSES[c.status],
			missingPack: 'missing' in view,
			outstanding: s?.outstanding ?? 0,
			expiring: s?.expiring.length ?? 0,
			expired: s?.expired.length ?? 0,
			awaiting: s?.awaitingVerification.length ?? 0
		};
	});
	return {
		filter,
		candidates: filter.attention ? rows.filter((r) => r.outstanding || r.expiring || r.expired || r.missingPack) : rows,
		tracks: Object.entries(TRACK_LABELS).map(([value, label]) => ({ value, label })),
		statuses: Object.entries(CANDIDATE_STATUSES).map(([value, label]) => ({ value, label }))
	};
};

import type { DatabaseSync } from 'node:sqlite';
import { localDate } from '../standards/dates.ts';
import type { LoadedPack } from '../standards/pack.ts';
import { getSettings } from '../settings.ts';
import { currentStandards, type Candidate } from './candidates.ts';
import { summarize, type CandidateSummary } from './summary.ts';
import { iecStatus } from './iec.ts';
import { latestVerifications } from './verifications.ts';

/** A candidate's standards pack and derived summary, or why it cannot be computed. */
export function candidateView(
	db: DatabaseSync,
	candidate: Candidate,
	findPack: (id: string, version: string) => LoadedPack | undefined,
	now = new Date()
): { pack: LoadedPack; summary: CandidateSummary } | { missing: string } {
	const decision = currentStandards(db, candidate.id);
	const pack = decision && findPack(decision.packId, decision.packVersion);
	if (!decision || !pack) {
		return { missing: decision ? `${decision.packId} version ${decision.packVersion}` : 'no standards pack recorded' };
	}
	const { warnDays } = getSettings(db);
	const context = candidate.track === 'iec' ? { iecStartedOn: iecStatus(db, candidate.id).startedOn ?? undefined } : {};
	return { pack, summary: summarize(pack, candidate.track, latestVerifications(db, candidate.id), localDate(now), warnDays, context) };
}

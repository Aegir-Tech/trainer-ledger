import type { DatabaseSync } from 'node:sqlite';
import { localDate } from '../standards/dates.ts';
import type { EvaluationContext } from '../standards/evaluate.ts';
import type { LoadedPack } from '../standards/pack.ts';
import { getSettings } from '../settings.ts';
import { currentStandards, type Enrollment } from './enrollments.ts';
import { summarize, type CourseSummary } from './summary.ts';
import { iecStatus } from './iec.ts';
import { logFacts } from '../training/log.ts';
import { latestVerifications } from './verifications.ts';

/** What requirement rules need besides the verification records. */
export const evaluationContext = (db: DatabaseSync, enrollment: Enrollment): EvaluationContext => ({
	iecStartedOn: enrollment.track === 'iec' ? (iecStatus(db, enrollment.id).startedOn ?? undefined) : undefined,
	log: logFacts(db, enrollment.id)
});

/** An enrollment's standards pack and derived summary, or why it cannot be computed. */
export function enrollmentView(
	db: DatabaseSync,
	enrollment: Enrollment,
	findPack: (id: string, version: string) => LoadedPack | undefined,
	now = new Date()
): { pack: LoadedPack; summary: CourseSummary } | { missing: string } {
	const decision = currentStandards(db, enrollment.id);
	const pack = decision && findPack(decision.packId, decision.packVersion);
	if (!decision || !pack) {
		return { missing: decision ? `${decision.packId} version ${decision.packVersion}` : 'no standards pack recorded' };
	}
	const { warnDays } = getSettings(db);
	const context = evaluationContext(db, enrollment);
	return { pack, summary: summarize(pack, enrollment.track, latestVerifications(db, enrollment.id), localDate(now), warnDays, context) };
}

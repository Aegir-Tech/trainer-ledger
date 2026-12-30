import type { DatabaseSync } from 'node:sqlite';
import { localDate } from '../standards/dates.ts';
import type { LoadedPack } from '../standards/pack.ts';
import { getSettings } from '../settings.ts';
import { currentStandards, type Enrollment } from './enrollments.ts';
import { summarize, type CourseSummary } from './summary.ts';
import { iecStatus } from './iec.ts';
import { latestVerifications } from './verifications.ts';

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
	const context = enrollment.track === 'iec' ? { iecStartedOn: iecStatus(db, enrollment.id).startedOn ?? undefined } : {};
	return { pack, summary: summarize(pack, enrollment.track, latestVerifications(db, enrollment.id), localDate(now), warnDays, context) };
}

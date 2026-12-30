import { app, findPack } from '../context.ts';
import { currentStandards } from '../courses/enrollments.ts';
import { getSettings } from '../settings.ts';
import type { LogContext } from './log.ts';
import { serverTimeZone } from './time.ts';

/** The running app's database, instructor, clock and time zone, for the training log's pages. */
export function logContext(user: string): LogContext {
	const { trainerName, trainerMember } = getSettings(app().db);
	return { actor: { user, trainerName, trainerMember }, now: new Date(), timeZone: serverTimeZone() };
}

/** The standards pack recorded for a course, if it is installed. */
export function packFor(enrollmentId: string) {
	const decision = currentStandards(app().db, enrollmentId);
	return decision && findPack(decision.packId, decision.packVersion);
}

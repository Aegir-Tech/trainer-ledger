import { evaluate, isOutstanding, type EvaluationContext, type Latest, type RequirementStatus } from '../standards/evaluate.ts';
import { requirementsFor, type Pack, type Track } from '../standards/pack.ts';

export interface CandidateSummary {
	prerequisites: RequirementStatus[];
	paperwork: RequirementStatus[];
	/** Requirements not yet satisfied (expiring still counts as satisfied). */
	outstanding: number;
	expiring: RequirementStatus[];
	expired: RequirementStatus[];
	/** Received but not yet verified. */
	awaitingVerification: RequirementStatus[];
}

/** Every applicable requirement's derived status for one candidate, plus what needs the trainer's attention. */
export function summarize(
	pack: Pack,
	track: Track,
	latest: Map<string, Latest>,
	asOf: string,
	warnDays: number,
	context: EvaluationContext
): CandidateSummary {
	const all = requirementsFor(pack, track).map((r) => ({ category: r.category, status: evaluate(r, latest, asOf, warnDays, context) }));
	const statuses = all.map((a) => a.status);
	const flat = statuses.flatMap((s) => [s, ...(s.items ?? [])]);
	return {
		prerequisites: all.filter((a) => a.category === 'prerequisite').map((a) => a.status),
		paperwork: all.filter((a) => a.category === 'paperwork').map((a) => a.status),
		outstanding: statuses.filter((s) => isOutstanding(s.state)).length,
		expiring: statuses.filter((s) => s.state === 'expiring'),
		expired: statuses.filter((s) => s.state === 'expired'),
		awaitingVerification: flat.filter((s) => s.state === 'received')
	};
}

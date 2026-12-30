import { evaluate, isOutstanding, type EvaluationContext, type Latest, type RequirementStatus } from '../standards/evaluate.ts';
import { requirementsFor, type Pack, type Track } from '../standards/pack.ts';

export interface CourseSummary {
	prerequisites: RequirementStatus[];
	paperwork: RequirementStatus[];
	/** Hours, activities, evaluations and sign-offs. Empty when the standards pack has none to measure against. */
	training: RequirementStatus[];
	trainingOutstanding: number;
	/** Prerequisites and paperwork not yet satisfied (expiring still counts as satisfied). */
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
): CourseSummary {
	const all = requirementsFor(pack, track).map((r) => ({ category: r.category, status: evaluate(r, latest, asOf, warnDays, context) }));
	const statuses = all.map((a) => a.status);
	const flat = statuses.flatMap((s) => [s, ...(s.items ?? [])]);
	return {
		prerequisites: all.filter((a) => a.category === 'prerequisite').map((a) => a.status),
		paperwork: all.filter((a) => a.category === 'paperwork').map((a) => a.status),
		training: all.filter((a) => a.category === 'training').map((a) => a.status),
		trainingOutstanding: all.filter((a) => a.category === 'training' && isOutstanding(a.status.state)).length,
		outstanding: all.filter((a) => a.category !== 'training' && isOutstanding(a.status.state)).length,
		expiring: statuses.filter((s) => s.state === 'expiring'),
		expired: statuses.filter((s) => s.state === 'expired'),
		awaitingVerification: flat.filter((s) => s.state === 'received')
	};
}

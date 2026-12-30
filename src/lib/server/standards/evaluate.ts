import { addMonths, daysUntil } from './dates.ts';
import type { Status } from '../../status.ts';
import { isMeasured, type MeasuredRule, type Requirement, type Rule } from './pack.ts';
import { hoursText, measure, type LogFact } from './training.ts';

export type { Status };
export type VerificationState = 'pending' | 'received' | 'verified' | 'requires_correction' | 'not_applicable';

/** The fields of the latest verification record that evaluation needs. */
export interface Latest {
	state: VerificationState;
	valueNumber: number | null;
	/** Time underwater from a logbook, in minutes. */
	valueMinutes: number | null;
	valueDate: string | null;
	expiresOn: string | null;
	verifiedOn: string | null;
	verifier: string;
}

/** Facts from outside the verification records that some rules need. */
export interface EvaluationContext {
	/** When the candidate's IEC started, for the IEC attendance window. */
	iecStartedOn?: string;
	/** The course's current training log records. */
	log?: LogFact[];
}

export interface ItemStatus {
	id: string;
	label: string;
	state: Status;
	detail: string;
}

export interface RequirementStatus extends ItemStatus {
	items?: ItemStatus[];
}

/** Satisfied for now: everything else still needs the trainer's attention. */
export const isOutstanding = (s: Status) => s !== 'met' && s !== 'expiring' && s !== 'not_applicable';

type Single = Pick<ItemStatus, 'state' | 'detail'>;

function expiry(date: string, asOf: string, warnDays: number): Single {
	const days = daysUntil(asOf, date);
	if (days < 0) return { state: 'expired', detail: `Expired ${date}` };
	if (days <= warnDays) return { state: 'expiring', detail: `Expires ${date} (${days} day${days === 1 ? '' : 's'})` };
	return { state: 'met', detail: `Current until ${date}` };
}

function single(
	rule: Exclude<Rule, MeasuredRule>,
	allowNA: boolean,
	v: Latest | undefined,
	asOf: string,
	warnDays: number,
	context: EvaluationContext
): Single {
	if (!v || v.state === 'pending') return { state: 'pending', detail: 'Not received' };
	if (v.state === 'received') return { state: 'received', detail: 'Received, not yet verified' };
	if (v.state === 'requires_correction') return { state: 'needs_correction', detail: 'Needs correction' };
	if (v.state === 'not_applicable') {
		return allowNA
			? { state: 'not_applicable', detail: 'Not applicable' }
			: { state: 'needs_correction', detail: 'Marked not applicable, which this requirement does not allow' };
	}
	switch (rule.kind) {
		case 'min_number':
			if (v.valueNumber === null) return { state: 'needs_correction', detail: 'No number recorded' };
			return v.valueNumber >= rule.min
				? { state: 'met', detail: `${v.valueNumber} ${rule.unit}` }
				: { state: 'not_met', detail: `${v.valueNumber} of ${rule.min} ${rule.unit}` };
		case 'months_since': {
			if (!v.valueDate) return { state: 'needs_correction', detail: 'No date recorded' };
			const eligible = addMonths(v.valueDate, rule.months);
			return eligible <= asOf
				? { state: 'met', detail: `Since ${v.valueDate}` }
				: { state: 'not_met', detail: `Eligible from ${eligible}` };
		}
		case 'current_until':
			if (!v.expiresOn) return { state: 'needs_correction', detail: 'No expiration date recorded' };
			return expiry(v.expiresOn, asOf, warnDays);
		case 'medical': {
			if (!v.valueDate || v.valueDate > asOf) return { state: 'needs_correction', detail: 'Approval date missing or in the future' };
			const limit = addMonths(v.valueDate, rule.maxMonths);
			return expiry(v.expiresOn && v.expiresOn < limit ? v.expiresOn : limit, asOf, warnDays);
		}
		case 'attend_within': {
			if (!v.valueDate) return { state: 'needs_correction', detail: `No ${rule.dateLabel.toLowerCase()} recorded` };
			const deadline = addMonths(v.valueDate, rule.months);
			const started = context.iecStartedOn;
			if (started) {
				return started <= deadline
					? { state: 'met', detail: `IEC started ${started}, within the window` }
					: { state: 'needs_correction', detail: `IEC started ${started}, after the ${deadline} deadline: review` };
			}
			const days = daysUntil(asOf, deadline);
			if (days < 0) return { state: 'expired', detail: `IEC attendance deadline passed ${deadline}` };
			if (days <= warnDays) return { state: 'expiring', detail: `Attend IEC by ${deadline} (${days} day${days === 1 ? '' : 's'})` };
			return { state: 'met', detail: `Attend IEC by ${deadline}` };
		}
		case 'logbook': {
			if (v.valueNumber === null) return { state: 'needs_correction', detail: 'No number of dives recorded' };
			const minutes = v.valueMinutes ?? 0;
			const recorded = `${v.valueNumber} dives${v.valueMinutes === null ? '' : `, ${hoursText(minutes)} underwater`}`;
			return rule.options.some((o) => v.valueNumber! >= o.dives && minutes >= Math.round((o.hours ?? 0) * 60))
				? { state: 'met', detail: recorded }
				: { state: 'not_met', detail: recorded };
		}
		case 'completed_on':
			return v.valueDate ? { state: 'met', detail: `Completed ${v.valueDate}` } : { state: 'needs_correction', detail: 'No date recorded' };
		case 'confirm':
		case 'all_items':
		case 'at_least_items':
			return { state: 'met', detail: v.verifiedOn ? `Verified ${v.verifiedOn}` : 'Verified' };
	}
}

/** Derives a requirement's status from the latest verification and training log records only; nothing is stored as a flag. */
export function evaluate(
	requirement: Requirement,
	latest: Map<string, Latest>,
	asOf: string,
	warnDays: number,
	context: EvaluationContext = {}
): RequirementStatus {
	const base = { id: requirement.id, label: requirement.label };
	const rule = requirement.rule;
	if (isMeasured(rule)) return { ...base, ...measure(rule, context.log ?? []) };
	if (!requirement.items) {
		return { ...base, ...single(rule, requirement.allowNotApplicable === true, latest.get(requirement.id), asOf, warnDays, context) };
	}
	const items = requirement.items.map((item) => ({
		id: item.id,
		label: item.label,
		...single({ kind: 'confirm' }, false, latest.get(item.id), asOf, warnDays, context)
	}));
	const met = items.filter((i) => i.state === 'met').length;
	if (rule.kind === 'at_least_items') {
		return met >= rule.min
			? { ...base, state: 'met', detail: `${met} verified (${rule.min} needed)`, items }
			: { ...base, state: 'pending', detail: `${met} of ${rule.min} needed`, items };
	}
	return met === items.length
		? { ...base, state: 'met', detail: `All ${met} verified`, items }
		: { ...base, state: 'pending', detail: `${met} of ${items.length} verified`, items };
}

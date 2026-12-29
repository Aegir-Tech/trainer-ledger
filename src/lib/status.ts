/** Display labels and badge styles for derived requirement statuses (shared by server and pages). */
export type Status = 'met' | 'expiring' | 'expired' | 'not_met' | 'received' | 'pending' | 'needs_correction' | 'not_applicable';

export const STATUS_LABELS: Record<Status, string> = {
	met: 'Met',
	expiring: 'Expiring',
	expired: 'Expired',
	not_met: 'Not met',
	received: 'Received',
	pending: 'Outstanding',
	needs_correction: 'Needs correction',
	not_applicable: 'Not applicable'
};

export const STATUS_BADGE: Record<Status, string> = {
	met: 'badge-met',
	expiring: 'badge-warn',
	expired: 'badge-bad',
	not_met: 'badge-bad',
	received: 'badge-info',
	pending: 'badge-neutral',
	needs_correction: 'badge-bad',
	not_applicable: 'badge-neutral'
};

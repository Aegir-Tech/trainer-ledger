/** Supporting-document categories from spec section 5. */
export const DOCUMENT_TYPES = {
	credential: 'Certification or credential',
	logbook: 'Logbook evidence',
	medical_clearance: 'Medical clearance',
	liability_release: 'Liability release',
	member_agreement: 'Member agreement',
	dive_leader_application: 'Dive Leader Application',
	tracking_sheet: 'Official tracking sheet',
	prior_credit: 'Prior experience or credit',
	supplemental_record: 'Signed supplemental record',
	idc_iec_paperwork: 'IDC/IEC paperwork',
	other: 'Other'
} as const;

export type DocumentType = keyof typeof DOCUMENT_TYPES;

export const isDocumentType = (value: string): value is DocumentType => Object.hasOwn(DOCUMENT_TYPES, value);

export const STATUS_LABELS = {
	unverified: 'Not verified',
	in_progress: 'In progress',
	verified: 'Verified',
	requires_correction: 'Needs correction',
	expired: 'Expired',
	superseded: 'Replaced'
} as const;

export type DocumentStatus = keyof typeof STATUS_LABELS;

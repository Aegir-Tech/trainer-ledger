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
	record_folder: 'Completed Dive Leader Record Folder',
	submitted_form: 'Form submitted to the agency',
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

/** The document type to suggest when capturing evidence for a requirement. */
export function suggestDocumentType(requirementId: string): DocumentType {
	const rules: [RegExp, DocumentType][] = [
		[/medical/, 'medical_clearance'],
		[/liability/, 'liability_release'],
		[/member_agreement/, 'member_agreement'],
		[/dive_leader_application/, 'dive_leader_application'],
		[/tracking_sheet|tracker|idc_completion/, 'tracking_sheet'],
		[/record_folder/, 'record_folder'],
		[/dives|experience_areas|supervised_hours/, 'logbook'],
		[/prior_credit/, 'prior_credit'],
		[/first_aid|oxygen|advanced|rescue|specialties|pro_credential|certified/, 'credential']
	];
	return rules.find(([re]) => re.test(requirementId))?.[1] ?? 'other';
}

import type { DatabaseSync } from 'node:sqlite';
import { listDocuments, type DocumentRecord } from '../documents/store.ts';
import { DOCUMENT_TYPES } from '../documents/types.ts';
import type { VerificationState } from '../standards/evaluate.ts';
import { TRACK_LABELS, findRequirement, type LoadedPack, type Track } from '../standards/pack.ts';
import { STATES, type LogState } from '../training/log.ts';
import { folderPhotos } from './iec.ts';
import { VERIFICATION_STATES } from './verifications.ts';

/** Every way a record can use a file, the most telling first. */
const USES = {
	verified: { label: 'Verified', badge: 'badge-met' },
	requires_correction: { label: VERIFICATION_STATES.requires_correction, badge: 'badge-bad' },
	received: { label: VERIFICATION_STATES.received, badge: 'badge-info' },
	log_pending: { label: STATES.pending, badge: 'badge-info' },
	pending: { label: VERIFICATION_STATES.pending, badge: 'badge-neutral' },
	not_applicable: { label: VERIFICATION_STATES.not_applicable, badge: 'badge-neutral' },
	earlier: { label: 'Only in an earlier record', badge: 'badge-neutral' },
	removed: { label: 'Only in a removed record', badge: 'badge-neutral' }
} as const;
type UseState = keyof typeof USES;
const ORDER = Object.keys(USES) as UseState[];
const isPast = (state: UseState) => state === 'earlier' || state === 'removed';

/** One record a file is attached to. */
export interface ProofUse {
	what: string;
	course: string;
	href: string;
	/** The state of that record, in words. */
	state: string;
}

export interface Proof {
	label: string;
	badge: string;
	/** How the file relates to its uses, in words. */
	relation: string;
	uses: ProofUse[];
}

type FindPack = (id: string, version: string) => LoadedPack | undefined;
type Found = { documentId: string; track: Track; what: string; href: string; state: UseState };

/** Requirements: the newest record of each one decides, in the same order as `latestVerifications()`. */
function verificationUses(db: DatabaseSync, ids: string, findPack: FindPack): Found[] {
	const rows = db
		.prepare(
			`SELECT l.document_id AS documentId, e.id AS enrollmentId, e.track, c.requirement_id AS requirementId, c.pack_id AS packId,
				c.pack_version AS packVersion, c.state, MAX(v.id = c.id) AS cited
			 FROM verification_evidence l
			 JOIN verifications v ON v.id = l.verification_id
			 JOIN enrollments e ON e.id = v.enrollment_id
			 JOIN verifications c ON c.id = (
				SELECT n.id FROM verifications n WHERE n.enrollment_id = v.enrollment_id AND n.requirement_id = v.requirement_id
				ORDER BY n.recorded_at DESC, n.rowid DESC LIMIT 1)
			 WHERE l.document_id IN (SELECT value FROM json_each(?))
			 GROUP BY l.document_id, c.id`
		)
		.all(ids) as unknown as {
		documentId: string;
		enrollmentId: string;
		track: Track;
		requirementId: string;
		packId: string;
		packVersion: string;
		state: VerificationState;
		cited: number;
	}[];
	return rows.map((r) => {
		const pack = findPack(r.packId, r.packVersion);
		const found = pack && findRequirement(pack, r.requirementId);
		return {
			documentId: r.documentId,
			track: r.track,
			what: found ? `${found.requirement.label}${found.item ? `: ${found.item.label}` : ''}` : r.requirementId,
			// Without its standards pack a requirement has no page of its own.
			href: found ? `/courses/${r.enrollmentId}/verify/${r.requirementId}` : `/courses/${r.enrollmentId}`,
			state: r.cited ? r.state : 'earlier'
		};
	});
}

/** The training log: the last revision of each entry decides. A removed entry still names its files, but no longer counts. */
function trainingUses(db: DatabaseSync, ids: string): Found[] {
	const rows = db
		.prepare(
			`SELECT l.document_id AS documentId, e.track, c.entry_id AS entryId, c.title, c.on_date AS onDate, c.state, MAX(t.id = c.id) AS cited
			 FROM training_log_evidence l
			 JOIN training_log t ON t.id = l.log_id
			 JOIN enrollments e ON e.id = t.enrollment_id
			 JOIN training_log c ON c.entry_id = t.entry_id AND c.revision = (SELECT MAX(n.revision) FROM training_log n WHERE n.entry_id = t.entry_id)
			 WHERE l.document_id IN (SELECT value FROM json_each(?))
			 GROUP BY l.document_id, c.id`
		)
		.all(ids) as unknown as { documentId: string; track: Track; entryId: string; title: string; onDate: string; state: LogState; cited: number }[];
	return rows.map((r) => ({
		documentId: r.documentId,
		track: r.track,
		what: `Training log: ${r.title}, ${r.onDate}`,
		href: `/training/${r.entryId}`,
		state: r.state === 'void' ? 'removed' : !r.cited ? 'earlier' : r.state === 'verified' ? 'verified' : 'log_pending'
	}));
}

/** Forms sent to the agency and the completed record folder. Capturing these is the record, so there is no other state. */
function handoffUses(db: DatabaseSync, ids: string, wanted: Set<string>): Found[] {
	const sent = db
		.prepare(
			`SELECT l.document_id AS documentId, e.id AS enrollmentId, e.track, s.form_name AS formName
			 FROM submission_documents l
			 JOIN submissions s ON s.id = l.submission_id
			 JOIN enrollments e ON e.id = s.enrollment_id
			 WHERE l.document_id IN (SELECT value FROM json_each(?))`
		)
		.all(ids) as unknown as { documentId: string; enrollmentId: string; track: Track; formName: string }[];
	return [
		...sent.map((s) => ({ ...s, what: `Form sent to the agency: ${s.formName}` })),
		...folderPhotos(db)
			.filter((f) => wanted.has(f.documentId))
			.map((f) => ({ ...f, what: 'Completed record folder' }))
	].map(({ documentId, enrollmentId, track, what }) => ({ documentId, track, what, href: `/courses/${enrollmentId}#iec`, state: 'verified' }));
}

/**
 * The status to show for each file, worked out from the records that use it now. The stored status only says whether it was
 * replaced. Records that no longer use a file are named only when no current one does.
 */
export function proofFor(db: DatabaseSync, docs: Pick<DocumentRecord, 'id' | 'status'>[], findPack: FindPack): Map<string, Proof> {
	const wanted = new Set(docs.map((d) => d.id));
	const ids = JSON.stringify([...wanted]);
	const byDocument = Map.groupBy([...verificationUses(db, ids, findPack), ...trainingUses(db, ids), ...handoffUses(db, ids, wanted)], (u) => u.documentId);
	return new Map(
		docs.map((doc) => {
			const all = byDocument.get(doc.id) ?? [];
			const current = all.filter((u) => !isPast(u.state));
			const uses = (current.length ? current : all).sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.what.localeCompare(b.what, 'en'));
			const best = uses[0]?.state;
			let status: { label: string; badge: string } = best ? USES[best] : { label: 'Not used as proof yet', badge: 'badge-neutral' };
			if (doc.status === 'superseded') status = { label: 'Replaced', badge: 'badge-neutral' };
			return [
				doc.id,
				{
					...status,
					relation: best === 'verified' ? 'Proof of' : 'Attached to',
					uses: uses.map((u) => ({ what: u.what, course: TRACK_LABELS[u.track], href: u.href, state: USES[u.state].label }))
				}
			];
		})
	);
}

/** A person's current documents, labelled for display and for choosing as evidence. Replaced ones are left out. */
export function personDocuments(db: DatabaseSync, personId: string, findPack: FindPack) {
	const docs = listDocuments(db, { personId });
	const proof = proofFor(db, docs, findPack);
	return docs.map((d) => ({ id: d.id, name: d.name, type: DOCUMENT_TYPES[d.docType], mediaType: d.mediaType, note: d.note, proof: proof.get(d.id)!, uploadedAt: d.uploadedAt }));
}

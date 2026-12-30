import type { DatabaseSync } from 'node:sqlite';
import { listDocuments } from './store.ts';
import { DOCUMENT_TYPES, STATUS_LABELS } from './types.ts';

/** A person's current documents, labelled for display. */
export const personDocuments = (db: DatabaseSync, personId: string) =>
	listDocuments(db, { personId }).map((d) => ({
		id: d.id,
		name: d.name,
		type: DOCUMENT_TYPES[d.docType],
		status: STATUS_LABELS[d.status],
		uploadedAt: d.uploadedAt
	}));

/** A person's current documents as evidence to choose from. */
export const evidenceChoices = (db: DatabaseSync, personId: string) => personDocuments(db, personId).map(({ id, name, type }) => ({ id, name, type }));

export const documentTypeChoices = () => Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label }));

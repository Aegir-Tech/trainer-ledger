import type { DatabaseSync } from 'node:sqlite';
import { listDocuments } from './store.ts';
import { DOCUMENT_TYPES } from './types.ts';

/** A person's current documents as evidence to choose from. */
export const evidenceChoices = (db: DatabaseSync, personId: string) =>
	listDocuments(db, { personId }).map((d) => ({ id: d.id, name: d.name, type: DOCUMENT_TYPES[d.docType] }));

export const documentTypeChoices = () => Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label }));

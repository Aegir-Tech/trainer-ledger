import { DOCUMENT_TYPES } from './types.ts';

export const documentTypeChoices = () => Object.entries(DOCUMENT_TYPES).map(([value, label]) => ({ value, label }));

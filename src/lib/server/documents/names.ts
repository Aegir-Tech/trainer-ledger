import { localDate } from '../standards/dates.ts';
import { DOCUMENT_TYPES, type DocumentType } from './types.ts';

export const MAX_NAME_LENGTH = 120;

/** What a document's displayed name is worked out from. */
export interface NameFacts {
	/** The name the trainer gave it, if any. */
	givenName: string | null;
	originalName: string;
	docType: DocumentType;
	mediaType: string;
	uploadedAt: string;
	/** Its place among the files uploaded together, from 1, and how many there were. */
	part: number;
	parts: number;
}

/** File names that cameras, phones and scanners give everything, without the extension. */
const GENERIC = [
	/^(?:images?|img|photos?|pictures?|pics?|camera|capture|scan|scanned documents?|document|file|download|unnamed|untitled|blob|fullsizerender)[\s_.()\d-]*$/i,
	/^(?:img|mvimg|pxl|dsc|dscn|dscf|p|cimg|sam)[_-]?e?\d{3,}[\s_.()\d-]*$/i,
	/^(?:img|image|pxl|mvimg)[_-]\d+[_-](?:wa\d+|\d+(?:[._-](?:mp|night|portrait|raw|hdr|burst|cover|original)[\w.-]*)?)$/i,
	/^(?:screen ?shot|whatsapp image|photo on)[\s_-]*\d(?:[\s\d_.:()-]|at|am|pm)*$/i,
	/^\d{8}[_-]\d{6}[\s_.()\d-]*$/,
	/^\d{13,}$/,
	/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
];

export const isGenericName = (fileName: string): boolean => {
	const stem = fileName.replace(/\.[a-z0-9]{1,5}$/i, '').trim();
	return GENERIC.some((re) => re.test(stem));
};

const pad = (n: number) => String(n).padStart(2, '0');

/** The name used when none was given: the original file name, or the type and upload time when that name says nothing. */
export function defaultName(d: Omit<NameFacts, 'givenName'>): string {
	if (!isGenericName(d.originalName)) return d.originalName;
	const kind = d.docType !== 'other' ? DOCUMENT_TYPES[d.docType] : d.mediaType.startsWith('image/') ? 'Photo' : 'Document';
	const at = new Date(d.uploadedAt);
	const part = d.parts > 1 ? ` (${d.part} of ${d.parts})` : '';
	return `${kind}, ${localDate(at)} ${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}${part}`;
}

/** The one way a document's name is chosen for display. */
export const displayName = (d: NameFacts): string => d.givenName ?? defaultName(d);

/** A typed name ready to store, null when left blank, or a message saying what is wrong with it. */
export function parseName(input: string): { name: string | null } | { problem: string } {
	const name = input.trim();
	// Direction overrides can make a name read as something else, such as a different extension.
	if (/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(name)) return { problem: 'Names cannot contain line breaks, tabs or other control characters.' };
	if (name.length > MAX_NAME_LENGTH) return { problem: `Names can be at most ${MAX_NAME_LENGTH} characters.` };
	return { name: name || null };
}

const EXTENSIONS: Record<string, string[]> = {
	'image/jpeg': ['jpg', 'jpeg'],
	'image/png': ['png'],
	'image/webp': ['webp'],
	'image/heic': ['heic', 'heif'],
	'application/pdf': ['pdf']
};
const KNOWN = new RegExp(`\\.(${Object.values(EXTENSIONS).flat().join('|')})$`, 'i');

/** The name as a file name that is safe on any system, ending in the extension of the stored type. */
export function downloadName(name: string, mediaType: string): string {
	const allowed = EXTENSIONS[mediaType] ?? [];
	const safe = name.toWellFormed().replace(/[\\/:*?"<>|\p{Cc}]/gu, '-').replace(/^[.\s]+/, '');
	const extension = KNOWN.exec(safe)?.[1];
	if (extension && allowed.includes(extension.toLowerCase())) return safe;
	const stem = safe.replace(KNOWN, '').replace(/[.\s]+$/, '') || 'document';
	return allowed.length ? `${stem}.${allowed[0]}` : stem;
}

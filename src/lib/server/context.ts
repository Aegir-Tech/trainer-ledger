import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import pkg from '../../../package.json' with { type: 'json' };
import { resolveOidc, type OidcConfig } from './auth/oidc.ts';
import { loadBringList, type BringList } from './courses/bringlist.ts';
import { loadSubmissionForms } from './courses/iec.ts';
import { resolveBackupDir, resolveContentDir, resolveCustomContentDir, resolveDataDir } from './config.ts';
import { openDatabase } from './db/open.ts';
import { cleanupStorage } from './documents/store.ts';
import { loadTopics, type Topic } from './presentations/content.ts';
import { ensureCustomContent, loadCustomContent, type PresentationContent } from './presentations/custom.ts';
import { loadPacks, type LoadedPack } from './standards/pack.ts';

export const APP_VERSION: string = pkg.version;

export interface AppContext {
	db: DatabaseSync;
	/** The sign-in provider, or null when the owner signs in with a password. */
	oidc: OidcConfig | null;
	dataDir: string;
	docsDir: string;
	backupRoot: string;
	packs: LoadedPack[];
	packErrors: { file: string; problems: string[] }[];
	bringList: BringList;
	submissionForms: string[];
	customDir: string;
	/** Presentation topics as bundled, before the trainer's changes. */
	bundledTopics: Topic[];
	topicErrors: { file: string; problems: string[] }[];
	presentations: PresentationContent;
}

let context: AppContext | undefined;

/** The process-wide database, storage locations and bundled content, set up on first use. */
export function app(): AppContext {
	if (!context) {
		const oidc = resolveOidc(process.env);
		const dataDir = resolveDataDir(process.env, process.cwd());
		const contentDir = resolveContentDir(process.env, process.cwd());
		const db = openDatabase(dataDir);
		const docsDir = path.join(dataDir, 'documents');
		cleanupStorage(db, docsDir);
		const customDir = resolveCustomContentDir(process.env, process.cwd());
		const { topics, errors: topicErrors } = loadTopics(path.join(contentDir, 'presentations'));
		try {
			ensureCustomContent(path.join(contentDir, 'custom-content-template'), customDir);
		} catch (err) {
			// Records must stay usable when only the custom wording is not.
			topicErrors.push({ file: customDir, problems: [`the custom-content folder could not be prepared: ${(err as Error).message}`] });
		}
		const { packs, errors } = loadPacks(path.join(contentDir, 'standards'));
		context = {
			db,
			oidc,
			dataDir,
			docsDir,
			backupRoot: resolveBackupDir(process.env, dataDir, process.cwd()),
			packs,
			packErrors: errors,
			bringList: loadBringList(path.join(contentDir, 'defaults', 'session0-bring-list.json')),
			submissionForms: loadSubmissionForms(path.join(contentDir, 'defaults', 'submission-forms.json')),
			customDir,
			bundledTopics: topics,
			topicErrors,
			presentations: loadCustomContent(db, topics, customDir, new Date())
		};
	}
	return context;
}

/** Reads the custom-content folder again, so edits apply without a restart. Sessions already started are unaffected. */
export function reloadPresentations(): PresentationContent {
	const context = app();
	context.presentations = loadCustomContent(context.db, context.bundledTopics, context.customDir, new Date());
	return context.presentations;
}

export const findPack = (id: string, version: string) => app().packs.find((p) => p.id === id && p.version === version);

const packKey = (p: { id: string; version: string }) => `${p.id}@${p.version}`;

/** Installed standards packs as form choices; the newest is listed last. */
export const packChoices = () =>
	app().packs.map((p) => ({ key: packKey(p), title: p.title, effectiveDate: p.effectiveDate, draft: p.review.status === 'draft' }));

export const packByKey = (key: string) => app().packs.find((p) => packKey(p) === key);

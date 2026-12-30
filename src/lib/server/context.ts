import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import pkg from '../../../package.json' with { type: 'json' };
import { loadBringList, type BringList } from './courses/bringlist.ts';
import { loadSubmissionForms } from './courses/iec.ts';
import { resolveBackupDir, resolveContentDir, resolveDataDir } from './config.ts';
import { openDatabase } from './db/open.ts';
import { cleanupStorage } from './documents/store.ts';
import { loadPacks, type LoadedPack } from './standards/pack.ts';

export const APP_VERSION: string = pkg.version;

export interface AppContext {
	db: DatabaseSync;
	dataDir: string;
	docsDir: string;
	backupRoot: string;
	packs: LoadedPack[];
	packErrors: { file: string; problems: string[] }[];
	bringList: BringList;
	submissionForms: string[];
}

let context: AppContext | undefined;

/** The process-wide database, storage locations and bundled content, set up on first use. */
export function app(): AppContext {
	if (!context) {
		const dataDir = resolveDataDir(process.env, process.cwd());
		const contentDir = resolveContentDir(process.env, process.cwd());
		const db = openDatabase(dataDir);
		const docsDir = path.join(dataDir, 'documents');
		cleanupStorage(db, docsDir);
		const { packs, errors } = loadPacks(path.join(contentDir, 'standards'));
		context = {
			db,
			dataDir,
			docsDir,
			backupRoot: resolveBackupDir(process.env, dataDir, process.cwd()),
			packs,
			packErrors: errors,
			bringList: loadBringList(path.join(contentDir, 'defaults', 'session0-bring-list.json')),
			submissionForms: loadSubmissionForms(path.join(contentDir, 'defaults', 'submission-forms.json'))
		};
	}
	return context;
}

export const findPack = (id: string, version: string) => app().packs.find((p) => p.id === id && p.version === version);

const packKey = (p: { id: string; version: string }) => `${p.id}@${p.version}`;

/** Installed standards packs as form choices; the newest is listed last. */
export const packChoices = () =>
	app().packs.map((p) => ({ key: packKey(p), title: p.title, effectiveDate: p.effectiveDate, draft: p.review.status === 'draft' }));

export const packByKey = (key: string) => app().packs.find((p) => packKey(p) === key);

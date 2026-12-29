import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import pkg from '../../../package.json' with { type: 'json' };
import { resolveBackupDir, resolveDataDir } from './config.ts';
import { openDatabase } from './db/open.ts';
import { cleanupStorage } from './documents/store.ts';

export const APP_VERSION: string = pkg.version;

export interface AppContext {
	db: DatabaseSync;
	dataDir: string;
	docsDir: string;
	backupRoot: string;
}

let context: AppContext | undefined;

/** The process-wide database and storage locations, set up on first use. */
export function app(): AppContext {
	if (!context) {
		const dataDir = resolveDataDir(process.env, process.cwd());
		const db = openDatabase(dataDir);
		const docsDir = path.join(dataDir, 'documents');
		cleanupStorage(db, docsDir);
		context = { db, dataDir, docsDir, backupRoot: resolveBackupDir(process.env, dataDir, process.cwd()) };
	}
	return context;
}

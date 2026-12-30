import path from 'node:path';

/** Where the database and documents live. User data stays outside the app tree. */
export function resolveDataDir(env: Record<string, string | undefined>, cwd: string): string {
	const configured = env.TRAINER_LEDGER_DATA_DIR?.trim();
	return path.resolve(cwd, configured || 'data');
}

/** Where backups go: TRAINER_LEDGER_BACKUP_DIR (e.g. another disk), else `backups` in the data folder. */
export function resolveBackupDir(env: Record<string, string | undefined>, dataDir: string, cwd: string): string {
	const configured = env.TRAINER_LEDGER_BACKUP_DIR?.trim();
	return configured ? path.resolve(cwd, configured) : path.join(dataDir, 'backups');
}

/** Bundled, application-managed content (standards packs, default lists): TRAINER_LEDGER_CONTENT_DIR or ./content. */
export function resolveContentDir(env: Record<string, string | undefined>, cwd: string): string {
	return path.resolve(cwd, env.TRAINER_LEDGER_CONTENT_DIR?.trim() || 'content');
}

/** The trainer's own presentation changes, outside the app and the records: TRAINER_LEDGER_CUSTOM_CONTENT_DIR or ./custom-content. */
export function resolveCustomContentDir(env: Record<string, string | undefined>, cwd: string): string {
	return path.resolve(cwd, env.TRAINER_LEDGER_CUSTOM_CONTENT_DIR?.trim() || 'custom-content');
}

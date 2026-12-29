import path from 'node:path';

/** Where the database and documents live. User data stays outside the app tree. */
export function resolveDataDir(env: Record<string, string | undefined>, cwd: string): string {
	const configured = env.TRAINER_LEDGER_DATA_DIR?.trim();
	return path.resolve(cwd, configured || 'data');
}

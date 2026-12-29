import type { DatabaseSync } from 'node:sqlite';
import { resolveDataDir } from '../config';
import { openDatabase } from './open';

let instance: DatabaseSync | undefined;

/** The process-wide database, opened on first use. */
export function db(): DatabaseSync {
	instance ??= openDatabase(resolveDataDir(process.env, process.cwd()));
	return instance;
}

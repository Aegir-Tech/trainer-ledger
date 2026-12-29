import { app } from '#lib/server/context.ts';
import { listBackups } from '#lib/server/backup/backup.ts';
import { listDocuments } from '#lib/server/documents/store.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { db, backupRoot } = app();
	return {
		documentCount: listDocuments(db).length,
		lastBackup: listBackups(backupRoot)[0]?.createdAt ?? null
	};
};

import { fail } from '@sveltejs/kit';
import { APP_VERSION, app } from '#lib/server/context.ts';
import { createBackup, listBackups, verifyBackup } from '#lib/server/backup/backup.ts';
import path from 'node:path';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	backups: listBackups(app().backupRoot),
	version: APP_VERSION
});

export const actions: Actions = {
	backup: () => {
		const { db, dataDir, backupRoot } = app();
		try {
			const summary = createBackup({ db, dataDir, backupRoot, now: new Date(), appVersion: APP_VERSION });
			return { message: `Backup created and verified: ${summary.name}.` };
		} catch (err) {
			return fail(500, { error: `Backup failed: ${(err as Error).message}` });
		}
	},
	verify: async ({ request }) => {
		const name = String((await request.formData()).get('name') ?? '');
		const { backupRoot } = app();
		if (!listBackups(backupRoot).some((b) => b.name === name)) return fail(404, { error: 'Backup not found.' });
		const result = verifyBackup(path.join(backupRoot, name));
		return result.ok
			? { message: `${name} passed verification.` }
			: fail(422, { error: `${name} failed verification: ${result.problems.join('; ')}` });
	}
};

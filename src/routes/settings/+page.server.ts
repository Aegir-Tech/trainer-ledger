import { fail } from '@sveltejs/kit';
import path from 'node:path';
import { APP_VERSION, app } from '#lib/server/context.ts';
import { createBackup, listBackups, verifyBackup } from '#lib/server/backup/backup.ts';
import { getSettings, saveSettings } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const { db, backupRoot, packs, packErrors } = app();
	return {
		settings: getSettings(db),
		packs: packs.map((p) => ({
			key: `${p.id}@${p.version}`,
			title: p.title,
			version: p.version,
			effectiveDate: p.effectiveDate,
			review: p.review,
			requirements: p.requirements.length,
			sha256: p.sha256,
			file: p.file,
			sources: p.sources
		})),
		packErrors,
		backups: listBackups(backupRoot),
		version: APP_VERSION
	};
};

export const actions: Actions = {
	identity: async ({ request }) => {
		const data = await request.formData();
		const identity = {
			trainerName: String(data.get('trainerName') ?? ''),
			trainerMember: String(data.get('trainerMember') ?? ''),
			warnDays: String(data.get('warnDays') ?? '').trim()
		};
		try {
			saveSettings(app().db, { ...identity, warnDays: identity.warnDays === '' ? NaN : Number(identity.warnDays) });
		} catch (err) {
			return fail(400, { identityError: (err as Error).message, identity });
		}
		return { identitySaved: true };
	},
	backup: () => {
		const { db, dataDir, backupRoot, customDir } = app();
		try {
			const summary = createBackup({ db, dataDir, backupRoot, customDir, now: new Date(), appVersion: APP_VERSION });
			const left = summary.skipped.length ? ` Not included from custom content: ${summary.skipped.join('; ')}.` : '';
			return { message: `Backup created and verified: ${summary.name}.${left}` };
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

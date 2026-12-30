// Restores a Trainer Ledger backup into a new, empty data folder.
// Usage: node scripts/restore.ts <backup folder> <new data folder>
import path from 'node:path';
import { CUSTOM_CONTENT, restoreBackup } from '../src/lib/server/backup/backup.ts';

const [backupDir, targetDir] = process.argv.slice(2);
if (!backupDir || !targetDir) {
	console.error('Usage: npm run restore -- <backup folder> <new data folder>');
	process.exit(2);
}

try {
	const target = path.resolve(targetDir);
	const { documents, customFiles } = restoreBackup(path.resolve(backupDir), target);
	console.log(`Restored and verified ${documents} documents into ${target}.`);
	console.log(`To switch, stop the app, set TRAINER_LEDGER_DATA_DIR=${target} and start it again.`);
	if (customFiles) {
		const custom = path.join(target, CUSTOM_CONTENT);
		console.log(`Your custom presentation files (${customFiles}) are in ${custom}.`);
		console.log(`Set TRAINER_LEDGER_CUSTOM_CONTENT_DIR=${custom} too, or copy its overrides folder into your custom-content folder.`);
	}
} catch (err) {
	console.error(`Restore failed: ${(err as Error).message}`);
	process.exit(1);
}

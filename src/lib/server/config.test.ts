import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { resolveBackupDir, resolveContentDir, resolveCustomContentDir, resolveDataDir } from './config.ts';

describe('resolveDataDir', () => {
	it('uses TRAINER_LEDGER_DATA_DIR when set', () => {
		expect(resolveDataDir({ TRAINER_LEDGER_DATA_DIR: '/srv/ledger' }, '/app')).toBe('/srv/ledger');
	});

	it('resolves a relative TRAINER_LEDGER_DATA_DIR against the working directory', () => {
		expect(resolveDataDir({ TRAINER_LEDGER_DATA_DIR: 'store' }, '/app')).toBe(path.join('/app', 'store'));
	});

	it('defaults to ./data under the working directory', () => {
		expect(resolveDataDir({}, '/app')).toBe(path.join('/app', 'data'));
	});

	it('ignores a blank value', () => {
		expect(resolveDataDir({ TRAINER_LEDGER_DATA_DIR: '  ' }, '/app')).toBe(path.join('/app', 'data'));
	});
});

describe('resolveBackupDir', () => {
	it('uses TRAINER_LEDGER_BACKUP_DIR when set, else backups in the data folder', () => {
		expect(resolveBackupDir({ TRAINER_LEDGER_BACKUP_DIR: '/mnt/usb/ledger' }, '/data', '/app')).toBe('/mnt/usb/ledger');
		expect(resolveBackupDir({ TRAINER_LEDGER_BACKUP_DIR: 'bk' }, '/data', '/app')).toBe(path.join('/app', 'bk'));
		expect(resolveBackupDir({}, '/data', '/app')).toBe(path.join('/data', 'backups'));
	});
});

describe('resolveContentDir', () => {
	it('uses TRAINER_LEDGER_CONTENT_DIR when set, else ./content', () => {
		expect(resolveContentDir({ TRAINER_LEDGER_CONTENT_DIR: '/opt/tl/content' }, '/app')).toBe('/opt/tl/content');
		expect(resolveContentDir({}, '/app')).toBe(path.join('/app', 'content'));
	});
});

describe('resolveCustomContentDir', () => {
	it('uses TRAINER_LEDGER_CUSTOM_CONTENT_DIR when set, else ./custom-content', () => {
		expect(resolveCustomContentDir({ TRAINER_LEDGER_CUSTOM_CONTENT_DIR: '/srv/custom' }, '/app')).toBe('/srv/custom');
		expect(resolveCustomContentDir({}, '/app')).toBe(path.join('/app', 'custom-content'));
	});
});

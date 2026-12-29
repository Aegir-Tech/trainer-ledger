import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { resolveDataDir } from './config';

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

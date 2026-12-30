import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	workers: 1,
	fullyParallel: false,
	webServer: {
		command: 'rm -rf test-results/e2e-data test-results/e2e-custom && npm run build && node server.js',
		port: 4173,
		env: { PORT: '4173', HOST: '127.0.0.1', ORIGIN: 'http://127.0.0.1:4173', TRAINER_LEDGER_DATA_DIR: 'test-results/e2e-data', TRAINER_LEDGER_CUSTOM_CONTENT_DIR: 'test-results/e2e-custom' },
		reuseExistingServer: false
	},
	// A step that cannot find its target fails quickly instead of using up the whole test.
	use: { baseURL: 'http://127.0.0.1:4173', actionTimeout: 10_000 }
});

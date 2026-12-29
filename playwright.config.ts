import { defineConfig } from '@playwright/test';

export default defineConfig({
	testDir: 'e2e',
	webServer: {
		command: 'rm -rf test-results/e2e-data && npm run build && node build',
		port: 4173,
		env: { PORT: '4173', HOST: '127.0.0.1', ORIGIN: 'http://127.0.0.1:4173', TRAINER_LEDGER_DATA_DIR: 'test-results/e2e-data' },
		reuseExistingServer: false
	},
	use: { baseURL: 'http://127.0.0.1:4173' }
});

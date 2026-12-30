import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [tailwindcss(), sveltekit({ adapter: adapter() })],
	server: { watch: { ignored: ['**/coverage/**', '**/test-results/**', '**/data/**', '**/custom-content/**', '**/build/**'] } },
	test: {
		include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
		environment: 'node',
		coverage: {
			provider: 'v8',
			include: ['src/lib/**/*.ts'],
			exclude: ['src/lib/**/*.test.ts'],
			reporter: ['text', 'lcov'],
			thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 }
		}
	}
});

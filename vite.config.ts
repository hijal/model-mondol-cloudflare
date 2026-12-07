import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-cloudflare';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	// Bundle svelte-select/svelte-floating-ui to avoid Node ESM subpath errors during SSR.
	ssr: { noExternal: ['svelte-select', 'svelte-floating-ui'] },
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			adapter: adapter({ platformProxy: { configPath: 'wrangler.dev.jsonc' } }),
			csrf: { checkOrigin: false }
		})
	],
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					setupFiles: ['./src/test-setup.server.ts'],
					fileParallelism: false,
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}', 'src/**/*.contract.spec.ts']
				}
			},

			{
				extends: './vite.config.ts',
				test: {
					name: 'contract',
					environment: 'node',
					setupFiles: ['./src/test-setup.server.ts'],
					fileParallelism: false,
					testTimeout: 120_000,
					include: ['src/**/*.contract.spec.ts']
				}
			}
		]
	}
});

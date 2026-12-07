import { defineConfig } from '@playwright/test';

const PORT = 4173;

export default defineConfig({
	webServer: {
		command: `pnpm build && pnpm exec wrangler dev --port ${PORT} --persist-to .wrangler/e2e-state --var ORIGIN:http://localhost:${PORT} --var SYNC_ON_START:false`,
		port: PORT,
		reuseExistingServer: !process.env.CI,
		timeout: 60_000
	},
	use: { baseURL: `http://localhost:${PORT}` },
	testMatch: '**/*.e2e.{ts,js}'
});

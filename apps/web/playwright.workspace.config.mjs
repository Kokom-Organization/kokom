import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  testMatch: ['workspace.spec.mjs', 'redesign.spec.mjs'],
  timeout: 30000,
  workers: 1,
  outputDir: 'test-results/workspace',
  reporter: 'list',
  use: { baseURL: 'http://127.0.0.1:5186', screenshot: 'only-on-failure' },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5186 --strictPort',
    url: 'http://127.0.0.1:5186',
    reuseExistingServer: false,
    env: { VITE_API_MODE: 'fake' },
  },
});

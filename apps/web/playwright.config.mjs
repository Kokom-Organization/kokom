import { defineConfig } from '@playwright/test';
import { readFileSync } from 'node:fs';
let settings = {};
try {
  settings = Object.fromEntries(
    readFileSync('../../.local/stack.env', 'utf8')
      .split(/\r?\n/)
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const i = l.indexOf('=');
        return [l.slice(0, i), l.slice(i + 1)];
      }),
  );
} catch {
  /* CI supplies explicit URLs. */
}
process.env.SMOKE_GATEWAY_URL ??= `http://127.0.0.1:${process.env.GATEWAY_PORT ?? settings.GATEWAY_PORT ?? '8080'}`;
export default defineConfig({
  testDir: './e2e',
  testIgnore: ['workspace.spec.mjs', 'redesign.spec.mjs'],
  timeout: 90000,
  workers: 1,
  outputDir: 'test-results/live',
  retries: 0,
  reporter: 'list',
  use: {
    baseURL: process.env.WEB_BASE_URL ?? 'http://127.0.0.1:5173',
    trace: 'off',
    screenshot: 'only-on-failure',
    launchOptions: {
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
  webServer: process.env.WEB_BASE_URL
    ? undefined
    : {
        command: 'node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort',
        url: 'http://127.0.0.1:5173',
        reuseExistingServer: false,
        env: { VITE_API_MODE: 'real', VITE_GATEWAY_URL: process.env.SMOKE_GATEWAY_URL },
      },
});

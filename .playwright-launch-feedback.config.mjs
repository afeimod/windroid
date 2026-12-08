import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests', testMatch: 'launch-feedback.spec.mjs', workers: 1,
  timeout: 30000, expect: { timeout: 5000 },
  outputDir: 'test-results-launch-feedback',
  use: { baseURL: 'http://127.0.0.1:4193', viewport: { width: 1024, height: 768 }, headless: true, screenshot: 'only-on-failure', trace: 'retain-on-failure' },
  webServer: { command: 'WINOID_PREVIEW_PORT=4193 node tools/preview.mjs', url: 'http://127.0.0.1:4193', reuseExistingServer: false, timeout: 15000 },
  reporter: [['list']]
});

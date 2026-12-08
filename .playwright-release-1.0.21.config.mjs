import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';
export default defineConfig({
  ...base,
  use: { ...base.use, baseURL: 'http://127.0.0.1:4201' },
  outputDir: '/tmp/winoid-1.0.21-final-results',
  webServer: { ...base.webServer, command: 'WINOID_PREVIEW_PORT=4201 node tools/preview.mjs', url: 'http://127.0.0.1:4201', reuseExistingServer: false },
  reporter: [['list'], ['json', { outputFile: '/tmp/winoid-1.0.21-web.json' }]],
});

import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';
export default defineConfig({ ...base, testIgnore: ['**/card-games.spec.mjs', '**/pinball*.spec.mjs', '**/games-catalog.spec.mjs'], outputDir: '/tmp/winoid-1.0.20-core-results', use: { ...base.use, baseURL: 'http://127.0.0.1:4194' }, webServer: { command: 'WINOID_PREVIEW_PORT=4194 node tools/preview.mjs', url: 'http://127.0.0.1:4194', reuseExistingServer: false, timeout: 15000 }, reporter: [['list'], ['json', { outputFile: '/tmp/winoid-1.0.20-core-web.json' }]] });

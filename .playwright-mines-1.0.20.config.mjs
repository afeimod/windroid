import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';
export default defineConfig({ ...base, testMatch: ['minesweeper-remake.spec.mjs','minesweeper-layout.spec.mjs'], use: { ...base.use, baseURL: 'http://127.0.0.1:4194' }, webServer: { command: 'WINOID_PREVIEW_PORT=4194 node tools/preview.mjs', url: 'http://127.0.0.1:4194', reuseExistingServer: false, timeout: 15000 } });

import { defineConfig } from '@playwright/test';
import base from './playwright.config.mjs';
export default defineConfig({ ...base, outputDir: '/tmp/winoid-1.0.20-final-results', webServer: { ...base.webServer, reuseExistingServer: false }, reporter: [['list'], ['json', { outputFile: '/tmp/winoid-1.0.20-web.json' }]] });

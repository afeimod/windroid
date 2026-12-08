import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  timeout: 30_000,
  expect: { timeout: 5000 },
  use: { baseURL:'http://127.0.0.1:4173', viewport:{width:1024,height:768}, headless:true, screenshot:'only-on-failure', trace:'retain-on-failure' },
  webServer: { command:'node tools/preview.mjs', url:'http://127.0.0.1:4173', reuseExistingServer:!process.env.CI, timeout:15_000 },
  reporter: [['list']]
});

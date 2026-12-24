import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 45_000,
  workers: 2,
  fullyParallel: true,
  use: {
    baseURL: 'http://localhost:4391',
    channel: process.env.PW_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined),
    launchOptions: { args: ['--enable-unsafe-swiftshader'] },
    viewport: { width: 1440, height: 900 },
  },
  webServer: { command: 'npm run preview -- --port 4391 --strictPort', url: 'http://localhost:4391', reuseExistingServer: !!process.env.REUSE },
});

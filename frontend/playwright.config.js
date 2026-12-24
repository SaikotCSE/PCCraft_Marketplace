// Browser tests: `npm run e2e`.
//
// They build the site and start it on a port of its own, and Django too unless
// it is already running. The database needs the demo data of
// `python manage.py seed_data`, and each run leaves an order in it.
import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);
const site = 'http://127.0.0.1:4173';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: site,
    contextOptions: { reducedMotion: 'reduce' },
    timezoneId: 'Asia/Dhaka',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'phone', use: devices['Pixel 7'], testMatch: /accessibility/ },
  ],
  webServer: [
    {
      command: 'python manage.py runserver 8000',
      cwd: '../backend',
      url: 'http://127.0.0.1:8000/api/v1/common/health/',
      reuseExistingServer: !ci,
    },
    { command: 'npm run build && npm run preview -- --port 4173 --strictPort', url: site },
  ],
});

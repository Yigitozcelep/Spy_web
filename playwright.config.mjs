// Playwright ayarları — E2E testleri (tests/e2e/*.spec.mjs).
// Her senaryo iki profilde koşar: Chromium + Pixel 7 (Android/V8) ve WebKit + iPhone 14 (iOS/JavaScriptCore).
// Sunucu: bağımlılıksız statik sunucu (tools/serve.mjs), app/ klasörünü http://127.0.0.1:4173/ adresinde yayınlar.
// Tarayıcılar: yerelde `npx playwright install chromium webkit`; CI bunu iş akışında yapar.

import { defineConfig, devices } from '@playwright/test';

const PORT = Number(process.env.PORT) || 4173;
const BASE_URL = `http://127.0.0.1:${PORT}/`;
const CI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: '**/*.spec.mjs',
  outputDir: './test-results',

  fullyParallel: true,
  forbidOnly: CI,
  retries: CI ? 1 : 0,
  workers: CI ? 2 : undefined,

  // Bir senaryo birkaç tarayıcı bağlamı (kurucu + oyuncular) açabildiği için cömert ama sonlu süreler.
  timeout: 60_000,
  expect: { timeout: 7_000 },

  reporter: CI ? [['list'], ['html', { open: 'never', outputFolder: 'playwright-report' }]] : [['list']],

  use: {
    baseURL: BASE_URL,
    serviceWorkers: 'allow', // çevrimdışı senaryosu service worker'a ihtiyaç duyar
    trace: 'off',
    screenshot: 'only-on-failure',
    video: 'off',
    actionTimeout: 10_000,
    navigationTimeout: 20_000,
  },

  projects: [
    {
      name: 'chromium-pixel7',
      use: { ...devices['Pixel 7'] },
    },
    {
      name: 'webkit-iphone14',
      use: { ...devices['iPhone 14'] },
    },
  ],

  webServer: {
    command: 'node tools/serve.mjs',
    url: BASE_URL,
    env: { PORT: String(PORT), HOST: '127.0.0.1' },
    reuseExistingServer: !CI,
    timeout: 30_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});

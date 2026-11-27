import { defineConfig, devices } from '@playwright/test'

const PORT = process.env.PORT || '5173'
const isPreview = process.env.E2E_TARGET === 'preview'
const serverCommand = isPreview
  ? `bun run preview --host 127.0.0.1 --port ${PORT} --strictPort`
  : 'bun run dev'

export default defineConfig({
  forbidOnly: !!process.env.CI,
  fullyParallel: true,
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'firefox',
      use: { ...devices['Desktop Firefox'] },
    },
    {
      name: 'webkit',
      use: { ...devices['Desktop Safari'] },
    },
    {
      name: 'mobile-chrome',
      use: { ...devices['Pixel 5'] },
    },
    {
      name: 'mobile-firefox',
      use: {
        browserName: 'firefox',
        deviceScaleFactor: devices['Galaxy S8'].deviceScaleFactor,
        hasTouch: devices['Galaxy S8'].hasTouch,
        userAgent: 'Mozilla/5.0 (Android 13; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0',
        viewport: devices['Galaxy S8'].viewport,
      },
    },
    {
      name: 'mobile-safari',
      use: { ...devices['iPhone 13'] },
    },
  ],
  reporter: 'html',
  retries: process.env.CI ? 2 : 0,
  testDir: './src/tests/e2e',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'on-first-retry',
  },
  webServer: {
    command: serverCommand,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    url: `http://127.0.0.1:${PORT}`,
  },
  workers: process.env.CI ? 1 : undefined,
})

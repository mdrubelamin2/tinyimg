import type { Page } from '@playwright/test'

import { E2E_PAGE_LOAD_TIMEOUT_MS } from './constants'

export async function openApp(page: Page): Promise<void> {
  await page.goto('/', { timeout: E2E_PAGE_LOAD_TIMEOUT_MS, waitUntil: 'load' })
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
}

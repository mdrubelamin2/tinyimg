import { expect, test } from '@playwright/test'
import path from 'node:path'

import { E2E_DEFAULT_TIMEOUT_MS, E2E_OPTIMIZATION_TIMEOUT_MS } from './constants'

const isPreview = process.env['E2E_TARGET'] === 'preview'

test.describe('TinyIMG offline', () => {
  test.skip(!isPreview, 'The dev server does not precache; run with E2E_TARGET=preview')

  test('starts and optimizes with the network off after one online visit', async ({
    context,
    page,
  }) => {
    const filePath = path.join(process.cwd(), 'test-images', 'png-1.png')
    const dropzone = page.getByRole('button', { name: /drop files or click to choose/i })

    await page.goto('/')
    await page.waitForFunction(() => navigator.serviceWorker.controller !== null)
    await page.reload()
    await dropzone.locator('input[type="file"]').setInputFiles(filePath)
    await expect(page.getByTestId('filename').first()).toContainText('png-1.png', {
      timeout: E2E_DEFAULT_TIMEOUT_MS,
    })
    await expect(page.getByText(/KB/i).first()).toBeVisible({
      timeout: E2E_OPTIMIZATION_TIMEOUT_MS,
    })

    await context.setOffline(true)
    await page.reload()
    await expect(dropzone).toBeVisible({ timeout: E2E_DEFAULT_TIMEOUT_MS })
    await dropzone.locator('input[type="file"]').setInputFiles(filePath)
    await expect(page.getByText(/KB/i).first()).toBeVisible({
      timeout: E2E_OPTIMIZATION_TIMEOUT_MS,
    })
  })
})

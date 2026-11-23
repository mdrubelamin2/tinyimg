import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import path from 'node:path'

import { E2E_DEFAULT_TIMEOUT_MS, E2E_OPTIMIZATION_TIMEOUT_MS } from './constants'

test.describe('TinyIMG Basic Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/')
  })

  test('smoke: optimize one image and get success', async ({ page }) => {
    const filePath = path.join(process.cwd(), 'test-images', 'png-1.png')
    if (!fs.existsSync(filePath)) return
    const dropzone = page.getByRole('button', {
      name: /drop files or click to choose/i,
    })
    await expect(dropzone).toBeVisible()
    // Prefer direct input injection: Chromium may use showOpenFilePicker (no Playwright filechooser event).
    await dropzone.locator('input[type="file"]').setInputFiles(filePath)
    const row = page.locator('[data-testid^="queue-row-"]').first()
    await expect(row).toBeVisible({ timeout: E2E_DEFAULT_TIMEOUT_MS })
    await expect(row.getByTestId('filename')).toContainText('png-1.png')
    await expect(row.getByText(/KB/i).first()).toBeVisible({
      timeout: E2E_OPTIMIZATION_TIMEOUT_MS,
    })
  })

  test('Escape closes the preview', async ({ page }) => {
    const filePath = path.join(process.cwd(), 'test-images', 'png-1.png')
    if (!fs.existsSync(filePath)) return
    await page.locator('input[type="file"]').setInputFiles(filePath)
    const row = page.locator('[data-testid^="queue-row-"]').first()
    await expect(row.getByRole('button', { name: /^Download / })).toHaveCount(1, {
      timeout: E2E_OPTIMIZATION_TIMEOUT_MS,
    })

    await page.getByRole('button', { name: /^Preview / }).click()
    const closeButton = page.getByRole('button', { name: 'Close preview' })
    await expect(closeButton).toBeVisible()

    await page.keyboard.press('Escape')
    await expect(closeButton).toHaveCount(0)
  })

  test('Download All streams a ZIP through the service worker', async ({ page }) => {
    const filePath = path.join(process.cwd(), 'test-images', 'png-1.png')
    if (!fs.existsSync(filePath)) return
    await page.locator('input[type="file"]').setInputFiles(filePath)
    const row = page.locator('[data-testid^="queue-row-"]').first()
    await expect(row.getByRole('button', { name: /^Download / })).toHaveCount(1, {
      timeout: E2E_OPTIMIZATION_TIMEOUT_MS,
    })

    const downloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: 'Download all as ZIP' }).click()
    const download = await downloadPromise

    expect(download.suggestedFilename()).toMatch(/\.zip$/)
    const zipPath = await download.path()
    expect(fs.readFileSync(zipPath).subarray(0, 2).toString('latin1')).toBe('PK')
  })

  test('should have the correct title', async ({ page }) => {
    await expect(page).toHaveTitle(/TinyIMG/)
  })

  test('should show the dropzone and hero section', async ({ page }) => {
    await expect(page.getByText('Drop images or folders here')).toBeVisible()
    await expect(page.getByText(/Paste directly or drag entire folders/)).toBeVisible()
  })

  test('should show the config panel', async ({ page }) => {
    await expect(page.getByRole('heading', { name: 'Configuration' })).toBeVisible()
    await expect(page.getByText('Output Formats')).toBeVisible()
    await expect(page.getByText('Target Dimensions')).toBeVisible()
    await expect(page.getByText('SVG Processing Format')).toBeVisible()
  })

  test('custom formats × custom sizes yields multiple download chips', async ({
    browserName,
    page,
  }) => {
    test.skip(
      browserName === 'webkit',
      'WebKit often does not finish dual AVIF+WebP WASM encodes within CI timeouts',
    )
    test.setTimeout(120_000)
    const filePath = path.join(process.cwd(), 'test-images', 'png-1.png')
    if (!fs.existsSync(filePath)) return

    await page.getByRole('button', { name: 'Custom' }).first().click()
    await page.getByRole('button', { name: 'AVIF' }).click()
    await page.getByRole('button', { name: 'Custom' }).nth(1).click()
    await page.getByRole('button', { name: /Apply to All/i }).click()

    const dropzone = page.getByRole('button', {
      name: /drop files or click to choose/i,
    })
    await dropzone.locator('input[type="file"]').setInputFiles(filePath)

    const row = page.locator('[data-testid^="queue-row-"]').first()
    await expect(row).toBeVisible({ timeout: E2E_DEFAULT_TIMEOUT_MS })
    await expect(row.getByText(/KB/i).first()).toBeVisible({
      timeout: E2E_OPTIMIZATION_TIMEOUT_MS,
    })
    await expect(row.getByRole('button', { name: /^Download /i })).toHaveCount(2, {
      timeout: E2E_OPTIMIZATION_TIMEOUT_MS,
    })
  })

  test('should render FAQ file-size entry', async ({ page }) => {
    await expect(page.getByText('Are there any file size limits?')).toBeVisible()
  })
})
